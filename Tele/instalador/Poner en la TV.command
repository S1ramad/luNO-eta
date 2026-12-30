#!/bin/bash
# Le pasa Luneta a la TV por el Wi-Fi. No sale a internet y se apaga solo en 30 minutos.
cd "$(dirname "$0")" || exit 1
clear 2>/dev/null
IP="${LUNETA_IP:-}"
if [ -z "$IP" ]; then for i in $(route -n get default 2>/dev/null | awk '/interface:/{print $2}') en0 en1; do IP=$(ipconfig getifaddr "$i" 2>/dev/null) && [ -n "$IP" ] && break; done; fi
if [ -z "$IP" ]; then echo "Esta Mac no está conectada a la red. Conéctala y vuelve a abrir esto."; read -r -p "Enter para cerrar"; exit 1; fi
if [ ! -f Luneta-TV.apk ]; then echo "Falta el archivo Luneta-TV.apk junto a este."; read -r -p "Enter para cerrar"; exit 1; fi
exec perl - "$IP" <<'PL'
use strict; use IO::Socket::INET; $| = 1; $SIG{CHLD} = 'IGNORE'; $SIG{PIPE} = 'IGNORE';
my ($ip, $apk) = ($ARGV[0], 'Luneta-TV.apk'); my $size = -s $apk; my ($s, $port);
for (8080, 8090, 8888, 9090) { $port = $_; $s = IO::Socket::INET->new(LocalPort => $_, Listen => 10, ReuseAddr => 1, Proto => 'tcp') and last }
$s or die "No encontré un puerto libre. Reinicia la Mac e inténtalo otra vez.\n";
print "\n  LUNETA PARA LA TV\n\n  En la TV abre la app Downloader y escribe:\n\n        $ip:$port\n\n  Luego toca Go. Deja esta ventana abierta mientras baja.\n  Si la Mac pregunta si acepta conexiones, di que sí.\n\n";
$SIG{ALRM} = sub { exit 0 }; alarm 1800;
while (1) {
  my $c = $s->accept or next; my $k = fork; if ($k) { close $c; next }
  alarm 600; my $first = <$c> // ''; while (my $l = <$c>) { last if $l =~ /^\r?\n$/ }
  my ($how, $path) = split ' ', $first; exit 0 unless ($how // '') =~ /^(GET|HEAD)$/;
  # Solo se entrega la app, pidan lo que pidan
  if ($path eq '/favicon.ico') { print $c "HTTP/1.0 404 No\r\nContent-Length: 0\r\n\r\n"; exit 0 }
  print $c "HTTP/1.0 200 OK\r\nContent-Type: application/vnd.android.package-archive\r\nContent-Length: $size\r\nContent-Disposition: attachment; filename=\"Luneta.apk\"\r\nConnection: close\r\n\r\n";
  exit 0 if $how eq 'HEAD';
  open my $f, '<:raw', $apk or exit 1; binmode $c; my $b; my $ok = 1; while (read $f, $b, 65536) { print $c $b or do { $ok = 0; last } }
  close $c or $ok = 0; print "  Listo: la TV ya la bajó. Ahora elige Instalar en la TV.\n" if $ok; exit 0;
}
PL
