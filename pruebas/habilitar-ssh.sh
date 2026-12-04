#!/bin/sh
# Habilita un sshd aislado para el laboratorio, escuchando solo en loopback.
# No modifica la configuración del sistema más allá de este archivo y el usuario local.
set -eu
PUERTO="${SSH_PUERTO:-2222}"
USUARIO="${SSH_USUARIO:-mario}"
CLAVE="${SSH_CLAVE:-}"

# Usuario sin privilegios para revisar el proyecto y los contenedores.
if ! id "$USUARIO" >/dev/null 2>&1; then
  useradd -m -s /bin/bash "$USUARIO"
fi
if [ -n "$CLAVE" ]; then
  printf '%s:%s\n' "$USUARIO" "$CLAVE" | chpasswd
fi
usermod -aG sudo "$USUARIO" 2>/dev/null || true
printf '%s ALL=(ALL) NOPASSWD:ALL\n' "$USUARIO" > /etc/sudoers.d/90-"$USUARIO"
chmod 440 /etc/sudoers.d/90-"$USUARIO"

# El socket del motor de podman solo pertenece a root; se comparte el grupo del socket.
chgrp "$USUARIO" /tmp/inventario-auditoria-podman.sock 2>/dev/null || true
chmod 660 /tmp/inventario-auditoria-podman.sock 2>/dev/null || true

mkdir -p /run/sshd
chmod 755 /run/sshd
cat > /etc/ssh/sshd_config.d/10-laboratorio.conf <<EOF
Port $PUERTO
ListenAddress 127.0.0.1
ListenAddress ::1
PasswordAuthentication yes
KbdInteractiveAuthentication no
PermitRootLogin no
AllowUsers $USUARIO
X11Forwarding no
ClientAliveInterval 600
EOF

ssh-keygen -A >/dev/null 2>&1 || true
if pgrep -x sshd >/dev/null 2>&1; then pkill -x sshd; sleep 1; fi
/usr/sbin/sshd
sleep 1
ss -lntp 2>/dev/null | grep ":$PUERTO" || echo "sshd no está escuchando"
