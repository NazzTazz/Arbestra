#!/usr/bin/python3
"""Root-owned deploy controller. Uploaded application code runs only as its own UID."""
import datetime
import base64
import fcntl
import hashlib
import json
import os
from pathlib import Path
import pwd
import re
import shutil
import subprocess
import sys
import tarfile
import time
import urllib.request
import urllib.error
import urllib.parse


SERVER = Path('/srv/arbestra')
BACKUPS = Path('/var/backups/arbestra')
CONFIGURATION = Path('/etc/arbestra')
AS_POSTGRES = ['runuser', '-u', 'postgres', '--']
RESERVE = 1536 * 1024 * 1024


def run(args, **kwargs):
    return subprocess.run(args, check=True, **kwargs)


def sql(database, query):
    return subprocess.check_output([*AS_POSTGRES, 'psql', '-XAt', '-v', 'ON_ERROR_STOP=1', database], input=query.encode()).decode().strip()


def migration_version(database):
    if sql(database, "SELECT to_regclass('public.kysely_migration') IS NOT NULL") != 't':
        return ''
    return sql(database, 'SELECT name FROM kysely_migration ORDER BY name')


def pending_migrations(release, applied):
    """Migrations of the release the database has not applied, from the compiled file names."""
    names = {file.stem for file in (release / 'api/dist/database/migrations').glob('[0-9][0-9][0-9]_*.js') if '.' not in file.stem}
    if not names:
        raise RuntimeError('No compiled migration in the release')
    return sorted(names - set(applied.splitlines()))


def check_copy(database):
    """Refuse a copy that cannot be faithful or cannot fit, while the services still run."""
    if sql('postgres', f"SELECT count(*) FROM pg_db_role_setting s JOIN pg_database d ON d.oid=s.setdatabase WHERE d.datname='{database}'") != '0':
        raise RuntimeError('Settings attached to the database would not follow a copy; deployment refused')
    size = int(sql('postgres', f"SELECT pg_database_size('{database}')"))
    if shutil.disk_usage(sql('postgres', 'SHOW data_directory')).free < size + RESERVE:
        raise RuntimeError('Not enough space for a copy of the database; deployment refused')


def access_list(database):
    return sql('postgres', f"SELECT a.grantee, a.privilege_type, a.is_grantable FROM pg_database d, aclexplode(d.datacl) a WHERE d.datname='{database}' ORDER BY 1, 2, 3")


def copy_database(source, target):
    """An exact copy. CREATE DATABASE keeps neither the owner nor the rights on the database itself."""
    owner = sql('postgres', f"SELECT quote_ident(pg_get_userbyid(datdba)) FROM pg_database WHERE datname='{source}'")
    sql('postgres', f'CREATE DATABASE {target} TEMPLATE {source} OWNER {owner};')
    if sql('postgres', f"SELECT datacl IS NULL FROM pg_database WHERE datname='{source}'") != 't':
        grants = sql('postgres', f"""SELECT format('GRANT %s ON DATABASE {target} TO %s%s;', a.privilege_type,
            CASE a.grantee WHEN 0 THEN 'PUBLIC' ELSE quote_ident(pg_get_userbyid(a.grantee)) END,
            CASE WHEN a.is_grantable THEN ' WITH GRANT OPTION' ELSE '' END)
            FROM pg_database d, aclexplode(d.datacl) a WHERE d.datname='{source}'""")
        sql('postgres', f'REVOKE ALL ON DATABASE {target} FROM PUBLIC, {owner};\n{grants}')
    if access_list(source) != access_list(target):
        raise RuntimeError('The copy does not have the rights of the database')


def swap_databases(live, replacement, aside):
    """`live` becomes `aside` and `replacement` becomes `live`, both or neither."""
    sql('postgres', f'BEGIN; ALTER DATABASE {live} RENAME TO {aside}; ALTER DATABASE {replacement} RENAME TO {live}; COMMIT;')


def on_database(url, database):
    return urllib.parse.urlsplit(url)._replace(path='/' + database).geturl()


def application(command, environment_file, user, directory, database=None):
    env = {'PATH': '/usr/local/bin:/usr/bin:/bin', 'HOME': '/nonexistent'}
    for line in environment_file.read_text().splitlines():
        if line and not line.startswith('#'):
            key, value = line.split('=', 1)
            env[key] = value
    if database:
        env['DATABASE_URL'] = on_database(env['DATABASE_URL'], database)
    account = pwd.getpwnam(user)
    run(command, env=env, cwd=directory, user=account.pw_uid, group=account.pw_gid, extra_groups=[])


def web_smoke(environment):
    access = json.loads(Path('/etc/arbestra/private-access.json').read_text())[environment]
    authorization = 'Basic ' + base64.b64encode((access['http_user'] + ':' + access['http_password']).encode()).decode()
    port = 3101 if environment == 'alpha' else 3201
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))

    def request(host, path='/', authenticated=True, extra=None):
        headers = {'Host': host}
        if authenticated:
            headers['Authorization'] = authorization
        headers.update(extra or {})
        request = urllib.request.Request(f'http://172.18.0.1:{port}' + path, headers=headers)
        try:
            response = opener.open(request, timeout=10)
        except urllib.error.HTTPError as error:
            response = error
        return response.code, response.read()

    hosts = [urllib.parse.urlsplit(access[key]).hostname for key in ('lobby', 'game', 'noc')]
    for index, host in enumerate(hosts):
        is_admin = index == 2
        if request(host, authenticated=False)[0] != (401 if is_admin else 200):
            raise RuntimeError('Unexpected public/private frontend access')
        status, body = request(host, authenticated=is_admin)
        if status != 200 or b'<script' not in body:
            raise RuntimeError('Frontend smoke check failed: ' + host)
        status, body = request(host, '/api/health', authenticated=is_admin)
        if status != 200 or json.loads(body).get('status') != 'ok':
            raise RuntimeError('API proxy smoke check failed')
        if request(host, '/api/health', authenticated=is_admin, extra={'Origin': 'https://untrusted.invalid'})[0] != 403:
            raise RuntimeError('Foreign origin was accepted')
        if not is_admin:
            status, body = request(host, '/api/auth/session', authenticated=False)
            if status != 401 or json.loads(body).get('code') != 'AUTHENTICATION_REQUIRED':
                raise RuntimeError('Player authentication is not enforced')
    if request(hosts[0], '/api/admin/session')[0] != 404:
        raise RuntimeError('Administrative route exposed on player host')
    status, body = request(hosts[2], '/api/admin/session')
    if status != 401 or json.loads(body).get('code') != 'AUTHENTICATION_REQUIRED':
        raise RuntimeError('Administrative authentication smoke check failed')


def main():
    environment, revision, digest, archive_name = sys.argv[1:]
    if environment not in ('alpha', 'staging') or not re.fullmatch('[a-f0-9]{40}', revision) or not re.fullmatch('[a-f0-9]{64}', digest):
        raise ValueError('Invalid deployment arguments')
    archive = Path(archive_name)
    if archive.is_symlink() or archive.parent != Path('/srv/arbestra/incoming') or not archive.is_file():
        raise ValueError('Invalid upload location')
    # One deployment/backup at a time across both environments on this small VPS.
    lock = open('/run/lock/arbestra-deploy.lock', 'w')
    fcntl.flock(lock, fcntl.LOCK_EX)
    if shutil.disk_usage(SERVER).free < RESERVE:
        raise RuntimeError('Less than 1.5 GiB available; deployment refused')
    root = SERVER / environment
    # Copy once through a non-following descriptor, into a root-owned directory.
    # The application UID cannot traverse the deploy account's incoming folder.
    verified_archive = root / ('.upload-' + revision + '.tar.gz')
    source_fd = os.open(archive, os.O_RDONLY | os.O_NOFOLLOW)
    with os.fdopen(source_fd, 'rb') as source, verified_archive.open('wb') as target:
        os.chmod(verified_archive, 0o600)
        shutil.copyfileobj(source, target)
    with verified_archive.open('rb') as source:
        if hashlib.file_digest(source, 'sha256').hexdigest() != digest:
            verified_archive.unlink()
            raise ValueError('Checksum mismatch')
    archive = verified_archive
    release = root / 'releases' / (revision + '-' + datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%S%f'))
    release.mkdir()
    release.chmod(0o755)
    user = 'arbestra-' + environment
    account = pwd.getpwnam(user)
    os.chown(release, account.pw_uid, account.pw_gid)
    with tarfile.open(archive) as bundle:
        members = bundle.getmembers()
        if len(members) > 50000 or sum(member.size for member in members) > 1024 * 1024 * 1024:
            raise ValueError('Expanded archive exceeds deployment limits')
        for member in members:
            target = (release / member.name).resolve()
            if not target.is_relative_to(release) or not member.name.split('/')[0] in ('api', 'web', 'revision', 'environment'):
                raise ValueError('Archive escapes release')
            if not (member.isfile() or member.isdir() or member.issym()):
                raise ValueError('Special/hardlinked archive entry rejected')
            if member.issym() and (Path(member.linkname).is_absolute() or not (target.parent / member.linkname).resolve().is_relative_to(release)):
                raise ValueError('External symlink rejected')
    # Extraction itself is unprivileged, including for hostile archives.
    os.chmod(archive, 0o644)
    try:
        run(['runuser', '-u', user, '--', 'tar', '-xzf', str(archive), '--no-same-owner', '--no-same-permissions', '-C', str(release)], umask=0o022)
    finally:
        archive.unlink()
    (release / 'api').chmod(0o700)
    if (release / 'revision').read_text().strip() != revision or (release / 'environment').read_text().strip() != environment:
        raise ValueError('Release identity mismatch')
    for file in ('api/dist/server.js', 'api/dist/database/migrate.js', 'api/dist/world-generator-worker.js', 'web/play/index.html', 'web/world/index.html', 'web/admin/index.html'):
        if not (release / file).is_file():
            raise ValueError('Incomplete release: ' + file)
    activate(environment, revision, release, root, user)


def activate(environment, revision, release, root, user):
    """Stop, back up, migrate, switch, check. A new migration runs on a copy of the
    database, which takes its place only once migrated: a failure never touches the live data."""
    current = root / 'current'
    previous = current.resolve() if current.is_symlink() else None
    database = 'arbestra_' + environment
    version_before = migration_version(database)
    pending = pending_migrations(release, version_before)
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%d%H%M%S')
    copy, retired, failed = (f'{database}_{role}_{stamp}' for role in ('next', 'old', 'failed'))
    if pending:
        check_copy(database)
    swapped = False
    services = [f'arbestra-api@{environment}', f'arbestra-generator@{environment}']
    stopped = False
    migration_started = False
    try:
        run(['systemctl', 'stop', *services])
        stopped = True
        backup = BACKUPS / (environment + '-' + release.name + '.dump')
        with backup.open('xb') as output:
            os.chmod(backup, 0o600)
            run([*AS_POSTGRES, 'pg_dump', '-Fc', database], stdout=output)
        run(['pg_restore', '--list', str(backup)], stdout=subprocess.DEVNULL)
        target = database
        started = time.monotonic()
        if pending:
            print(f'Copying {database} for {len(pending)} migration(s): {", ".join(pending)}', flush=True)
            copy_database(database, copy)
            target = copy
            print(f'Copied in {time.monotonic() - started:.1f} s', flush=True)
        started = time.monotonic()
        migration_started = True
        application(['/usr/local/bin/node', 'dist/database/migrate.js'], CONFIGURATION / (environment + '-migration.env'), user, release / 'api', target)
        # Runtime can mutate business data, never own tables or execute DDL.
        role = database + '_app'
        sql(target, f'GRANT USAGE ON SCHEMA public TO {role}; GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {role}; GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO {role}; REVOKE ALL ON kysely_migration, kysely_migration_lock FROM {role};')
        if pending:
            print(f'Migrated in {time.monotonic() - started:.1f} s', flush=True)
            swap_databases(database, copy, retired)
            swapped = True
        next_link = root / 'next'
        next_link.unlink(missing_ok=True)
        next_link.symlink_to(release)
        next_link.replace(current)
        run(['systemctl', 'start', *services])
        port = 3100 if environment == 'alpha' else 3200
        for attempt in range(60):
            try:
                with urllib.request.urlopen(f'http://127.0.0.1:{port}/api/health', timeout=2) as response:
                    if response.status == 200:
                        break
            except OSError:
                pass
            time.sleep(1)
        else:
            raise RuntimeError('API health check failed')
        # Real runtime-role SQL read and production dependency/worker availability.
        application(['/usr/local/bin/node', '--input-type=module', '-e', "import pg from 'pg'; const p=new pg.Pool({connectionString:process.env.DATABASE_URL,max:1}); try {await p.query('SELECT count(*) FROM worlds');} finally {await p.end();}"], CONFIGURATION / (environment + '.env'), user, release / 'api')
        run(['systemctl', 'is-active', *services, 'arbestra-web@' + environment])
        web_smoke(environment)
        # Keep current + two older releases. Never prune data/backups here.
        for old in sorted((root / 'releases').iterdir(), key=lambda p: p.stat().st_mtime, reverse=True)[3:]:
            if old != current.resolve() and old.is_dir() and not old.is_symlink():
                shutil.rmtree(old)
        for old in sorted(BACKUPS.glob(environment + '-*.dump'), key=lambda p: p.stat().st_mtime, reverse=True)[3:]:
            old.unlink()
        if swapped:
            print(f'Previous database kept as {retired}; drop it by hand once the release is accepted.', flush=True)
        print(f'DEPLOYED {environment} {revision}', flush=True)
    except Exception:
        if stopped:
            run(['systemctl', 'stop', *services])
            try:
                if swapped:
                    swap_databases(database, retired, failed)
                    print(f'Previous database restored; the migrated one is kept as {failed}.', flush=True)
                elif pending:
                    sql('postgres', f'DROP DATABASE IF EXISTS {copy};')
            except Exception as error:
                print(f'Database cleanup failed: {error}', flush=True)
            # Only restore old code automatically if the schema did not change.
            if previous and (not migration_started or migration_version(database) == version_before):
                current.unlink(missing_ok=True)
                current.symlink_to(previous)
                run(['systemctl', 'start', *services])
                print('Previous code restored; database unchanged.', flush=True)
            else:
                print('Services stopped: schema changed or first release. Inspect logs/backup; no automatic database restore.', flush=True)
        raise


if __name__ == '__main__':
    main()
