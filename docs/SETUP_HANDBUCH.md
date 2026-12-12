# NexuzConn (AetherVM Console) — Komplettes Setup- & Betriebshandbuch

Dieses Handbuch beschreibt die vollständige Architektur, Installation, Absicherung und Wartung von **NexuzConn** (`nexuzconn.nexuzcode.de`) auf einem **Ubuntu 24.04 KVM / Root-Server**.  
Das Frontend läuft als statische Single-Page-Application unter `/var/www/nexuzconn` und kommuniziert per **WSS (WebSocket Secure)** und **HTTPS REST** mit einer isolierten **Mini-VM (`systemd-nspawn` + `OverlayFS`)**, deren System-Binaries strikt **Read-Only** geschützt sind.

---

## 1. Systemarchitektur & Sicherheitsmodell

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│  Browser (https://nexuzconn.nexuzcode.de)                                   │
│  • Echtzeit-Terminal  • Dateidownload  • SSH-Keys  • Logs  • Benutzer       │
└───────────────────────────────┬─────────────────────────────────────────────┘
                                │ HTTPS / WSS (TLS 1.3 via Let's Encrypt)
                                ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  Nginx Reverse Proxy (Port 80 / 443)                                        │
│  • /       -> Statische Dateien aus /var/www/nexuzconn (try_files SPA)      │
│  • /ws     -> Proxy-Upgrade nach 127.0.0.1:8443 (WebSocket PTY Stream)      │
│  • /api/   -> Proxy nach 127.0.0.1:8443 (Downloads, Keys, Users, Health)    │
└───────────────────────────────┬─────────────────────────────────────────────┘
                                │ Localhost (Bearer Token Auth)
                                ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  NexuzConn Backend-Agent (/opt/nexuzconn-agent/agent.mjs)                   │
│  • Node.js 22 + Express + ws + node-pty                                     │
│  • Startet pro Session eine isolierte Shell via systemd-nspawn              │
└───────────────────────────────┬─────────────────────────────────────────────┘
                                │ Namespace-Isolation (PID / Mount / IPC)
                                ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│  Ubuntu 24.04 Mini-VM (/var/lib/minivm/merged)                              │
│  ┌───────────────────────────────────┬────────────────────────────────────┐ │
│  │ Lowerdir (SquashFS, Read-Only)    │ Upperdir (Beschreibbar, RW)        │ │
│  │ /bin, /sbin, /usr/bin, /lib       │ /workspace, /home, /var/log, /etc  │ │
│  │ -> Schreibversuche liefern EROFS  │ -> Nutzerdaten, Logs & SSH-Keys    │ │
│  └───────────────────────────────────┴────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Warum SquashFS + OverlayFS + `systemd-nspawn`?
1. **Unveränderliche System-Binaries (`EROFS`)**: Das Basis-Image (`/var/lib/minivm/rootfs.ro.sqsh`) ist als komprimiertes SquashFS Read-Only eingehängt. Zusätzlich werden `/bin`, `/sbin`, `/usr/bin` und `/lib` per `mount -o remount,ro,bind` gesperrt. Selbst innerhalb einer Shell sind Manipulationen an Systemprogrammen (`rm /usr/bin/curl`, `apt install`, Binary-Ersetzung) blockiert.
2. **Beschreibbarer Arbeitsbereich (`upperdir`)**: Alle Änderungen unter `/workspace`, `/home`, `/etc/ssh` und `/var/log` landen im separaten `upperdir` (`/var/lib/minivm/upper`). Dadurch lassen sich Nutzerdaten sauber sichern oder mit einem Klick zurücksetzen.
3. **KVM-Container-Isolation (`systemd-nspawn`)**: Im Gegensatz zu einem einfachen `chroot` trennt `systemd-nspawn` Prozessbäume (PID-Namespace), Mount-Tabellen und IPC sauber vom Host-VPS.

---

## 2. Voraussetzungen, DNS & Firewall

### Server-Anforderungen
- **Virtualisierung**: KVM oder dedizierter Root-Server (Ubuntu 24.04 LTS empfohlen; Kernel mit `overlay` und `squashfs` Unterstützung).
- **Ressourcen**: Mindestens 1 vCPU, 1 GB RAM, 10 GB freier Speicherplatz.
- **Repository**: `https://github.com/calvin96ronksley-creator/nexuzcode-ssh-terminal.git`

### DNS-Konfiguration
Lege vor der Zertifikatsausstellung bei deinem DNS-Provider folgenden Eintrag an:
- **Typ**: `A` (und optional `AAAA` für IPv6)
- **Host / Name**: `nexuzconn` (ergibt `nexuzconn.nexuzcode.de`)
- **Ziel**: Öffentliche IPv4-Adresse deines Ubuntu VPS

Prüfe auf dem VPS, ob die DNS-Auflösung greift:
```bash
dig +short nexuzconn.nexuzcode.de
```

### Firewall (`ufw`) konfigurieren
Es müssen nur SSH, HTTP (für Let's Encrypt Challenge/Redirect) und HTTPS geöffnet sein. Port `8443` des Backend-Agenten lauscht **ausschließlich** auf `127.0.0.1` und darf **nicht** extern freigegeben werden.

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
sudo ufw status
```

---

## 3. All-in-One Installation (Empfohlen)

Im Repository liegt das automatisierte Installationsskript unter `scripts/setup-nexuzconn.sh`.

```bash
# Skript herunterladen oder aus dem geklonten Repo starten
chmod +x setup-nexuzconn.sh
sudo bash setup-nexuzconn.sh
```

### Was das Skript automatisch erledigt
1. Installiert alle Systemabhängigkeiten (`git`, `nginx`, `certbot`, `debootstrap`, `squashfs-tools`, `systemd-container`, `ufw`, `Node.js 22`).
2. Baut das minimale Ubuntu-24.04-Rootfs inkl. `/workspace`-Dateien und komprimiert es in `/var/lib/minivm/rootfs.ro.sqsh`.
3. Installiert `/usr/local/bin/minivm-mount.sh` und den Systemd-Dienst `minivm-mount.service` (damit die OverlayFS-Mounts bei jedem Reboot aktiv bleiben).
4. Generiert automatisch `VM_AGENT_TOKEN` und `AGENT_SESSION_SECRET` in `/opt/nexuzconn-agent/.env`, erstellt `package.json` + `agent.mjs` und startet `nexuzconn-agent.service`.
5. Klont das Frontend-Repository nach `/opt/nexuzconn-ui`, schreibt `.env.production` (`VITE_DEFAULT_MODE=live`), baut `dist/` und kopiert alle Assets nach `/var/www/nexuzconn`.
6. Konfiguriert Nginx & Firewall (`ufw`) für `nexuzconn.nexuzcode.de` und holt ein Let's Encrypt SSL-Zertifikat via `certbot`.
7. Speichert alle Zugangsdaten in `/root/.nexuzconn-credentials.txt` und gibt eine **1-Klick Auto-Connect URL** (`https://nexuzconn.nexuzcode.de/#mode=live&token=...`) aus.

---

## 4. Manuelle Einrichtung (Referenz & Nachvollziehbarkeit)

Falls du einzelne Schritte manuell ausführen oder anpassen möchtest:

### Schritt A: Mini-VM Rootfs & OverlayFS erstellen
```bash
sudo mkdir -p /var/lib/minivm/{rootfs-base,lower-ro,upper,work,merged}
sudo debootstrap --variant=minbase noble /var/lib/minivm/rootfs-base http://archive.ubuntu.com/ubuntu/

sudo chroot /var/lib/minivm/rootfs-base /bin/bash -c "
  mkdir -p /workspace /etc/ssh /var/log /tmp &&
  chmod 1777 /tmp &&
  useradd -m -s /bin/bash vmadmin &&
  chown -R vmadmin:vmadmin /workspace
"

sudo mksquashfs /var/lib/minivm/rootfs-base /var/lib/minivm/rootfs.ro.sqsh -comp zstd
```

### Schritt B: Persistenter Mount-Service (`/etc/systemd/system/minivm-mount.service`)
Die Mount-Logik in `/usr/local/bin/minivm-mount.sh` hängt zuerst das SquashFS ein, legt das OverlayFS darüber und sperrt `/usr/bin`, `/usr/sbin` sowie `/usr/lib` zusätzlich per `remount,ro,bind` (Symlinks wie `/bin`, `/sbin`, `/lib` werden unter Ubuntu 24.04 sauber übersprungen).

Prüfen ob der Mount nach Start aktiv ist:
```bash
mount | grep minivm
# Erwartete Ausgabe enthält:
# overlay on /var/lib/minivm/merged type overlay (...)
# ... on /var/lib/minivm/merged/usr/bin type squashfs (ro,...)
```

### Schritt C: Backend-Agent (`/opt/nexuzconn-agent`)
Der Agent läuft als `nexuzconn-agent.service` mit `Requires=minivm-mount.service` auf `127.0.0.1:8443`.
Sein geheimes Token liegt geschützt (`chmod 600`) in `/opt/nexuzconn-agent/.env`:
```bash
sudo cat /opt/nexuzconn-agent/.env
```

### Schritt D: Frontend klonen, bauen & nach `/var/www/nexuzconn` kopieren
```bash
sudo mkdir -p /opt/nexuzconn-ui /var/www/nexuzconn
sudo git clone https://github.com/calvin96ronksley-creator/nexuzcode-ssh-terminal.git /opt/nexuzconn-ui
cd /opt/nexuzconn-ui
sudo npm install
sudo npm run build
sudo rm -rf /var/www/nexuzconn/*
sudo cp -r dist/* /var/www/nexuzconn/
sudo chown -R www-data:www-data /var/www/nexuzconn
```

---

## 5. Verbindung im Browser herstellen

### Variante A: 1-Klick Auto-Connect URL (Empfohlen)
Öffne direkt die am Ende des Setup-Skripts ausgegebene URL:
`https://nexuzconn.nexuzcode.de/#mode=live&token=<DEIN_TOKEN>`  
Das Frontend übernimmt den Token automatisch in den `sessionStorage`, bereinigt die Adresszeile sofort und verbindet sich direkt mit deiner Mini-VM.

### Variante B: Manuell im Setup-Tab
1. Öffne **`https://nexuzconn.nexuzcode.de`**.
2. Klicke oben rechts auf **VPS verbinden** (oder im Menü auf **VM-Backend Setup**).
3. Wähle **Live Ubuntu VPS** aus und prüfe die Felder:
   - **WebSocket PTY URL**: `wss://nexuzconn.nexuzcode.de/ws`
   - **REST API Base URL**: `https://nexuzconn.nexuzcode.de`
   - **Bearer Auth Token**: Wert aus `/opt/nexuzconn-agent/.env`
4. Klicke auf **Verbindung prüfen** (`GET /api/health` -> `200 OK`).
5. Wechsle zu **Konsole & Terminal**. Teste zum Beispiel:
   - `mount` (zeigt die aktiven OverlayFS-Layer)
   - `touch /usr/bin/test` (schlägt wie erwartet mit `Read-only file system` fehl)
   - `echo "hello" > /workspace/test.txt && download /workspace/test.txt`

---

## 6. Backend-API & WebSocket-Protokoll

Alle HTTP-Endpunkte erwarten den Header `Authorization: Bearer <VM_AGENT_TOKEN>`.

| Endpunkt | Methode | Beschreibung |
| :--- | :--- | :--- |
| `/api/health` | `GET` | Prüft Erreichbarkeit, OverlayFS-Status, Isolation und Read-Only-Flag |
| `/api/files/list?path=...` | `GET` | Listet Dateien und Verzeichnisse in der Mini-VM auf |
| `/api/files/download?path=...` | `GET` | Lädt eine Datei aus `/var/lib/minivm/merged` (mit Path-Traversal-Schutz) |
| `/api/ssh-keys` | `POST` | Fügt einen OpenSSH Public Key in `etc/ssh/authorized_keys` der Mini-VM hinzu |
| `/api/ssh-keys/:id` | `DELETE` | Bestätigt Schlüssel-Entfernung |
| `/api/users` | `POST` | Legt einen Linux-Benutzer innerhalb der Mini-VM an |
| `/api/logs` | `GET` | Liefert die letzten Agenten-Logs aus `journalctl` |
| `/ws?token=...` | `WSS` | Bidirektionaler PTY-Stream (`exec`, `input`, `signal: SIGINT` -> `stdout`) |

---

## 7. Wartung, Updates & Backups

### Frontend nach Code-Änderungen aktualisieren
```bash
cd /opt/nexuzconn-ui
sudo git pull --ff-only
sudo npm install
sudo npm run build
sudo rm -rf /var/www/nexuzconn/*
sudo cp -r dist/* /var/www/nexuzconn/
sudo chown -R www-data:www-data /var/www/nexuzconn
```

### System-Binaries im Read-Only-Image aktualisieren
Da `/usr/bin` im Betrieb gesperrt ist, aktualisierst du Pakete am Basis-Rootfs und baust das SquashFS neu:
```bash
sudo systemctl stop nexuzconn-agent
# Unmount der aktiven Layer
sudo umount /var/lib/minivm/merged/{bin,sbin,usr/bin,lib} /var/lib/minivm/merged /var/lib/minivm/lower-ro

# Basis-Rootfs updaten & neu packen
sudo chroot /var/lib/minivm/rootfs-base apt-get update
sudo chroot /var/lib/minivm/rootfs-base apt-get upgrade -y
sudo mksquashfs /var/lib/minivm/rootfs-base /var/lib/minivm/rootfs.ro.sqsh -comp zstd -noappend

# Dienste wieder starten
sudo systemctl start minivm-mount
sudo systemctl start nexuzconn-agent
```

### Backup des beschreibbaren Workspace (`upperdir`)
```bash
sudo tar -czf "/root/minivm-upper-backup-$(date +%F).tar.gz" -C /var/lib/minivm upper
```

### Auth-Token rotieren
```bash
NEW_TOKEN=$(openssl rand -hex 32)
echo "VM_AGENT_TOKEN=${NEW_TOKEN}" | sudo tee /opt/nexuzconn-agent/.env >/dev/null
sudo chmod 600 /opt/nexuzconn-agent/.env
sudo systemctl restart nexuzconn-agent
echo "Neuer Token: ${NEW_TOKEN}"
```

### Logs & Status prüfen
```bash
sudo systemctl status minivm-mount nexuzconn-agent nginx
sudo journalctl -u nexuzconn-agent -f
sudo tail -f /var/log/nginx/error.log
```

---

## 8. Troubleshooting

| Problem | Ursache | Lösung |
| :--- | :--- | :--- |
| **WebSocket verbindet nicht** | Nginx-Upgrade-Header fehlen oder Agent gestoppt | `sudo systemctl status nexuzconn-agent` und `sudo nginx -t` prüfen; sicherstellen, dass `wss://` (nicht `ws://`) genutzt wird. |
| **HTTP 401 Unauthorized** | Token im UI stimmt nicht mit `.env` überein | Token mit `sudo cat /opt/nexuzconn-agent/.env` auslesen und im Tab **VM-Backend Setup** exakt übernehmen. |
| **Certbot schlägt fehl** | DNS A-Record zeigt noch nicht auf den VPS oder Port 80 blockiert | `dig +short nexuzconn.nexuzcode.de` und `sudo ufw status` prüfen, danach `sudo certbot --nginx -d nexuzconn.nexuzcode.de` wiederholen. |
| **Dateien in `/usr/bin` sind beschreibbar** | `minivm-mount.service` lief nicht vor dem Agenten | `sudo systemctl restart minivm-mount && mount \| grep usr/bin` ausführen (`ro` muss sichtbar sein). |
| **`systemd-nspawn` startet nicht** | Kernel-/AppArmor-Restriktion oder LXC-Host statt KVM | `sudo journalctl -u nexuzconn-agent -n 50` prüfen; bei Bedarf `systemd-nspawn` testen: `sudo systemd-nspawn -D /var/lib/minivm/merged /bin/ls`. |
