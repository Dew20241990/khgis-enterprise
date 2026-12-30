# Installation on the local network

> **Not yet run as containers.** The build environment cannot download container images. `compose.yaml` was checked for validity and each part (API, migrations, account script, backup) was tested outside containers. Plan a trial installation before real use.

## Needed

A PC or server on Ubuntu 24.04 or Debian 12, 4 cores, 8 GB of memory, 200 GB SSD (photographs are about 150 to 400 KB each), a UPS, a fixed address, and Docker with Compose. Internet is needed for the first build and for the map background; the rest works on the local network.

## Install

```bash
git clone <repository> /opt/oures && cd /opt/oures/deploy
./setup.sh geomanager.oures.lan          # or the fixed address, e.g. 192.168.1.20
docker compose up -d --build
docker compose ps                        # app must be "healthy"
read -rs P; echo "$P" | docker compose exec -T app dotnet Oures.Api.dll create-admin admin; unset P
```
Keep a copy of `deploy/.env` outside the server. If you use a name, add it to the network's DNS or to each device's hosts file.

## Certificate

Caddy creates its own authority. Without it, browsers warn, and the camera, GPS and offline use on phones will not work.

```bash
docker compose cp proxy:/data/caddy/pki/authorities/local/root.crt oures-root.crt
```
- **Android:** Settings → Security → Encryption and credentials → Install a certificate → CA certificate.
- **iPhone:** open the file, install the profile, then Settings → General → About → Certificate Trust Settings → enable it.
- **Windows:** double-click → Install → Local Machine → Trusted Root Certification Authorities.

Then open `https://<name>` and, on phones, add it to the home screen.

## First steps

Sign in, change the password, then follow the list on the dashboard: employees and teams, trucks, sectors, assignment, first tour. Create one account per person under *Accounts and access* and link it to the employee.

## Map

1. **Choose the background.** *Administration → Map settings → Base map*. Read the provider's terms, then tick the licence box and note the contract. OpenStreetMap's public tiles are meant for light use; Esri's imagery needs an agreement for institutional use. For daily work, use a paid provider or your own tile server. A key written in the address is visible to every user: restrict it to your address at the provider.
2. **Decide who sees each layer**, on the same screen. The server applies it in lists too.
3. **Give editing rights** in *Accounts and access*: *GIS administrator* edits the whole map. Deleting is a separate right.
4. **Import the commune boundaries** in *Daïras and communes*, with their official source.

Fonts are part of the application. Only the map background needs Internet.

## Phones and maps

- **Tracking application:** build it with the institution's key ([android/README](../android/README.md)), install it on each phone, then run the [device test](MOBILE_TRACKING.md#device-test) before real use.
- **Roads and boundaries of Khenchela:** *Map → Edit map → Import file*, with the two files of `gis/data`. They stay marked preliminary and unverified. Backup first.
- **Reference map:** *Map settings → Reference maps*, with the picture and the JSON made by `gis/wilaya_map.py`.

## Update

```bash
cd /opt/oures/deploy && docker compose --profile tools run --rm tools backup && git pull && docker compose up -d --build
```

The database structure changes in this version (migrations `0004` to `0007`). The `migrate` service first makes a backup and verifies it; if that fails, nothing is changed. Then reload the page twice on each phone to replace the stored application.

## If something fails

| Sign | Check |
|---|---|
| "Disconnected" everywhere | `docker compose ps`, `docker compose logs app --tail 50` |
| "The database is unavailable" | `docker compose logs db --tail 50`, free disk space |
| Phone camera or GPS refused | the certificate is not trusted, or the address is `http://` |
| Grey map | no Internet for the background, or the provider refuses the address; records still show |
| Arabic in a different font | the page is an old stored copy: reload twice |

Ports 80 and 443 must not be opened to the Internet without a separate security review.
