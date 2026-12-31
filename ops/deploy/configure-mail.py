#!/usr/bin/env python3
"""Set the mail server of the forgotten-password links, as root on the VPS.

    sudo python3 configure-mail.py

Asks the sender address and its password (hidden, never on the command line),
checks the connection, then writes both environments. The configuration is read
when the API starts: the next deployment, or a restart, applies it.
"""
import getpass
import os
import re
import secrets
import smtplib
import ssl
import sys
import time
from pathlib import Path

CONFIG = Path('/etc/arbestra')
PORT = 465
LOBBIES = {'staging': 'https://play.arbestra.fr', 'alpha': 'https://play.arbestra.world'}


def hosts(address):
    """The servers to try for this address, in order."""
    return ['smtp.gmail.com'] if address.endswith('@gmail.com') else ['ssl0.ovh.net', 'smtp.mail.ovh.net']


def updated(text, values):
    """The same file with these values, each on one line; the others are kept."""
    lines = [line for line in text.splitlines() if line.split('=', 1)[0] not in values]
    return '\n'.join([*lines, *(f'{key}={value}' for key, value in values.items())]) + '\n'


def current(text, key):
    return next((line.split('=', 1)[1] for line in text.splitlines() if line.startswith(key + '=')), '')


def settings(environment, text, host, address, password):
    return {
        'LOBBY_ORIGIN': LOBBIES[environment],
        # Kept when it exists: a new one ends the links already sent.
        'PASSWORD_RESET_SECRET': current(text, 'PASSWORD_RESET_SECRET') or secrets.token_urlsafe(48),
        'SMTP_HOST': host,
        'SMTP_PORT': str(PORT),
        'SMTP_USER': address,
        'SMTP_PASSWORD': password,
        'MAIL_FROM': address,
    }


def main():
    if os.geteuid() != 0:
        sys.exit('À lancer avec sudo.')
    address = input("Adresse d'envoi : ").strip()
    password = getpass.getpass('Mot de passe de cette boîte (rien ne s’affiche) : ')
    if address.endswith('@gmail.com'):
        password = password.replace(' ', '')  # An application password is shown in groups.
    if not re.fullmatch(r'[^@\s"\'\\]+@[^@\s"\'\\]+', address):
        sys.exit('Adresse invalide.')
    # systemd gives these characters a meaning of their own in an environment file.
    if not password or re.search(r'[\s"\'\\]', password):
        sys.exit('Le mot de passe ne doit contenir ni espace, ni guillemet, ni apostrophe, ni antislash.')
    for host in hosts(address):
        try:
            with smtplib.SMTP_SSL(host, PORT, timeout=15, context=ssl.create_default_context()) as server:
                server.login(address, password)
            break
        except (OSError, smtplib.SMTPException) as error:
            print(f'{host} : connexion refusée ({type(error).__name__}).')
    else:
        sys.exit('Rien n’a été modifié.')
    for environment in LOBBIES:
        path = CONFIG / (environment + '.env')
        text = path.read_text()
        backup = path.with_name(f'{path.name}.pre-mail-{time.strftime("%Y%m%dT%H%M%S")}')
        for target, content in ((backup, text), (path, updated(text, settings(environment, text, host, address, password)))):
            temporary = target.with_name(target.name + '.tmp')
            descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
            with os.fdopen(descriptor, 'w') as file:
                file.write(content)
            os.replace(temporary, target)
        print(f'{environment} : configuré.')
    print('Pris en compte à la prochaine livraison.')


if __name__ == '__main__':
    main()
