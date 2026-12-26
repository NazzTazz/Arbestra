"""Database swap of deploy.py on a throwaway PostgreSQL server (PGHOST, PGPORT, PGUSER, a superuser).

PGHOST=127.0.0.1 PGUSER=postgres python3 ops/deploy/test_deploy.py
"""
import contextlib
import io
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import types
import unittest
from unittest import mock

if os.name == 'nt':  # POSIX modules main() needs, unused here.
    sys.modules.update(fcntl=types.ModuleType('fcntl'), pwd=types.ModuleType('pwd'))
import deploy

ENVIRONMENT = 'swap_test'
LIVE = 'arbestra_swap_test'
OWNER, APP = LIVE + '_owner', LIVE + '_app'


def databases():
    return deploy.sql('postgres', f"SELECT datname FROM pg_database WHERE datname LIKE '{LIVE}%' ORDER BY 1").splitlines()


def drop_all():
    for name in databases():
        deploy.sql('postgres', f'DROP DATABASE {name} WITH (FORCE);')
    deploy.sql('postgres', f'DROP ROLE IF EXISTS {OWNER}; DROP ROLE IF EXISTS {APP};')


class SwapTest(unittest.TestCase):
    def setUp(self):
        if not os.environ.get('PGHOST'):
            self.fail('PGHOST must name a throwaway PostgreSQL server')
        for name, value in {'AS_POSTGRES': [], 'RESERVE': 0}.items():
            self.patch(name, value)
        drop_all()
        self.addCleanup(drop_all)
        deploy.sql('postgres', f'CREATE ROLE {OWNER} LOGIN; CREATE ROLE {APP} LOGIN;')
        deploy.sql('postgres', f'CREATE DATABASE {LIVE} OWNER {OWNER};')
        deploy.sql(LIVE, f'''REVOKE ALL ON DATABASE {LIVE} FROM PUBLIC; GRANT CONNECT ON DATABASE {LIVE} TO {APP};
            REVOKE ALL ON SCHEMA public FROM PUBLIC; SET ROLE {OWNER};
            CREATE TABLE worlds(name text); INSERT INTO worlds VALUES ('kept');
            CREATE TABLE kysely_migration(name text); CREATE TABLE kysely_migration_lock(id text);
            INSERT INTO kysely_migration VALUES ('001_initial');''')
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name) / ENVIRONMENT
        self.previous, self.release = self.root / 'releases/previous', self.root / 'releases/new'
        self.previous.mkdir(parents=True)
        self.compiled = self.release / 'api/dist/database/migrations'
        self.compiled.mkdir(parents=True)
        for name in ('001_initial.js', '002_more.js', '002_more.test.js'):
            (self.compiled / name).touch()
        try:
            (self.root / 'current').symlink_to(self.previous, target_is_directory=True)
        except OSError:
            if os.name != 'nt':
                raise
            self.skipTest('Symbolic links are not allowed on this machine')
        self.running, self.calls = True, []
        self.migrate = lambda database: deploy.sql(database, f"SET ROLE {OWNER}; ALTER TABLE worlds ADD COLUMN added int; INSERT INTO kysely_migration VALUES ('002_more');")
        self.smoke = lambda environment: None
        self.patch('BACKUPS', Path(folder.name))
        # The server may run in a container: its data directory is not on this machine.
        usage = mock.patch('shutil.disk_usage', return_value=mock.Mock(free=1 << 40))
        usage.start()
        self.addCleanup(usage.stop)
        self.patch('run', self.fake_run)
        self.patch('application', self.fake_application)
        self.patch('web_smoke', lambda environment: self.smoke(environment))
        response = mock.MagicMock(status=200)
        response.__enter__.return_value = response
        health = mock.patch('urllib.request.urlopen', return_value=response)
        health.start()
        self.addCleanup(health.stop)

    def patch(self, name, value):
        patcher = mock.patch.object(deploy, name, value)
        patcher.start()
        self.addCleanup(patcher.stop)

    def fake_run(self, args, **kwargs):
        self.calls.append(args[:2])
        if args[:2] == ['systemctl', 'stop']:
            self.running = False
        elif args[:2] == ['systemctl', 'start']:
            self.running = True

    def fake_application(self, command, environment_file, user, directory, database=None):
        if 'dist/database/migrate.js' in command:
            self.assertFalse(self.running, 'a migration needs the services stopped')
            self.migrate(database)

    def activate(self):
        output = io.StringIO()
        try:
            with contextlib.redirect_stdout(output):
                deploy.activate(ENVIRONMENT, 'a' * 40, self.release, self.root, 'nobody')
        finally:
            self.output = output.getvalue()

    def columns(self, database):
        return deploy.sql(database, "SELECT string_agg(attname, ',' ORDER BY attnum) FROM pg_attribute WHERE attrelid='worlds'::regclass AND attnum>0")

    def assert_untouched(self):
        self.assertEqual(self.columns(LIVE), 'name')
        self.assertEqual(deploy.migration_version(LIVE), '001_initial')
        self.assertEqual(deploy.sql(LIVE, 'SELECT name FROM worlds'), 'kept')
        self.assertTrue(self.running)
        self.assertEqual((self.root / 'current').resolve(), self.previous.resolve())

    def test_the_migrated_copy_takes_the_place_of_the_database(self):
        rights = deploy.access_list(LIVE)
        self.activate()
        live, old = databases()
        self.assertEqual(live, LIVE)
        self.assertRegex(old, f'^{LIVE}_old_[0-9]+$')
        self.assertIn(old, self.output)
        self.assertEqual((self.columns(LIVE), self.columns(old)), ('name,added', 'name'))
        self.assertEqual(deploy.sql(LIVE, 'SELECT name FROM worlds'), 'kept')
        self.assertEqual(deploy.access_list(LIVE), rights)
        self.assertEqual(deploy.sql('postgres', f"""SELECT pg_get_userbyid(datdba), has_database_privilege('{APP}', datname, 'CONNECT'),
            has_database_privilege('public', datname, 'CONNECT') FROM pg_database WHERE datname='{LIVE}'"""), f'{OWNER}|t|f')
        self.assertEqual(deploy.sql(LIVE, f"SELECT has_table_privilege('{APP}', 'worlds', 'UPDATE'), has_table_privilege('{APP}', 'kysely_migration', 'SELECT')"), 't|f')
        self.assertTrue(self.running)
        self.assertEqual((self.root / 'current').resolve(), self.release.resolve())

    def test_a_failed_migration_leaves_the_database_untouched(self):
        def half(database):
            deploy.sql(database, "ALTER TABLE worlds ADD COLUMN half int; DELETE FROM worlds;")
            self.assertEqual(self.columns(database), 'name,half')
            raise RuntimeError('injected migration failure')
        self.migrate = half
        with self.assertRaisesRegex(RuntimeError, 'injected migration failure'):
            self.activate()
        self.assert_untouched()
        self.assertEqual(databases(), [LIVE])

    def test_a_release_that_does_not_start_gives_the_database_back(self):
        def broken(environment):
            self.assertEqual(self.columns(LIVE), 'name,added')
            raise RuntimeError('injected smoke failure')
        self.smoke = broken
        with self.assertRaisesRegex(RuntimeError, 'injected smoke failure'):
            self.activate()
        self.assert_untouched()
        live, failed = databases()
        self.assertRegex(failed, f'^{LIVE}_failed_[0-9]+$')
        self.assertEqual(self.columns(failed), 'name,added')

    def test_an_open_connection_stops_the_copy_not_the_game(self):
        client = subprocess.Popen(['psql', '-XAtq', LIVE], stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        try:
            client.stdin.write(b'SELECT 1;\n')
            client.stdin.flush()
            client.stdout.readline()
            with self.assertRaises(subprocess.CalledProcessError), contextlib.redirect_stderr(io.StringIO()):
                self.activate()
        finally:
            client.communicate(timeout=10)
        self.assert_untouched()
        self.assertEqual(databases(), [LIVE])

    def test_nothing_is_copied_without_a_new_migration(self):
        (self.compiled / '002_more.js').unlink()
        self.migrate = lambda database: self.assertEqual(database, LIVE)
        self.activate()
        self.assertEqual(databases(), [LIVE])
        self.assertEqual((self.root / 'current').resolve(), self.release.resolve())

    def test_a_copy_that_would_lose_settings_or_not_fit_is_refused_before_any_stop(self):
        deploy.sql('postgres', f"ALTER DATABASE {LIVE} SET work_mem = '8MB';")
        with self.assertRaisesRegex(RuntimeError, 'would not follow a copy'):
            self.activate()
        deploy.sql('postgres', f'ALTER DATABASE {LIVE} RESET ALL;')
        self.patch('RESERVE', 1 << 60)
        with self.assertRaisesRegex(RuntimeError, 'Not enough space'):
            self.activate()
        self.assertEqual(self.calls, [])
        self.assert_untouched()


class UrlTest(unittest.TestCase):
    def test_only_the_database_changes(self):
        self.assertEqual(deploy.on_database('postgresql://u:p@127.0.0.1:5432/live?a=1', 'copy'), 'postgresql://u:p@127.0.0.1:5432/copy?a=1')


if __name__ == '__main__':
    unittest.main()
