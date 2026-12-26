# VPN

Only the apps that need it use the VPN: by default qBittorrent, SABnzbd and Prowlarr. ruTorrent, Deluge, Transmission, cross-seed and autobrr follow qBittorrent; NZBGet follows SABnzbd; FlareSolverr and Byparr follow Prowlarr. Jellyfin, Emby, Plex, Seerr, Sonarr, Radarr and the web pages keep your normal connection, so streaming is never slowed down.

- **Kill switch**: the VPN apps are cut off from the internet before they start and whenever the tunnel is down. They never fall back to your home connection but can still talk to the other apps. Their DNS goes through the tunnel too.
- **Private Internet Access (PIA)** needs no file: on the Stack page choose PIA, enter your username (`p1234567`) and password, pick a region or *Fastest*, and press **Save and apply**.
- **Any other provider**: put its WireGuard `.conf` (or OpenVPN `.ovpn`) in `appdata/goatmediastackarr/vpn/`, or upload it on the Stack page, and turn the VPN on.
- **Port forwarding**: PIA's own (`VPN_PORT_FORWARD=pia`) or NAT-PMP for ProtonVPN and similar (`natpmp`); the port is given to qBittorrent.
- **TMDB through the VPN**: some internet providers in India (Jio, for one) block TMDB. With the VPN on, GoatMediaStackarr, Seerr and Kometa reach TMDB (and Kometa its other sites) through it, while your home network and the apps here stay direct. `TMDB_VPN=false` keeps GoatMediaStackarr and Seerr direct; `KOMETA_VPN=false` does the same for Kometa. A proxy you set in Seerr yourself is left alone.
- **Leak test** on the Stack page compares the VPN apps' address with your server's. If it doesn't connect, Logs → VPN says why.

The container needs `--cap-add=NET_ADMIN --device=/dev/net/tun` and the two `--sysctl` settings from [[Installation]].

| Setting | Default | Meaning |
|---|---|---|
| `VPN_ENABLED` | `false` | Turn the VPN on |
| `VPN_PROVIDER` | | `pia` for Private Internet Access; empty uses your file |
| `VPN_REGION` | fastest | PIA region id, like `swiss` or `ca_toronto` |
| `VPN_TYPE` | `wireguard` | `wireguard` or `openvpn` (PIA always uses WireGuard) |
| `VPN_USER`, `VPN_PASS` | | PIA sign-in, or OpenVPN sign-in if needed |
| `VPN_APPS` | `qbittorrent,sabnzbd,prowlarr` | Which apps use the VPN (the others above follow) |
| `VPN_DNS` | from the VPN file | DNS through the tunnel |
| `VPN_PORT_FORWARD` | `off` | `pia` or `natpmp` |
| `VPN_PF_GATEWAY` | `10.2.0.1` | NAT-PMP gateway inside the tunnel |
| `TMDB_VPN` | `true` | With the VPN on, GoatMediaStackarr and Seerr reach TMDB through it |
| `KOMETA_VPN` | `true` | With the VPN on, Kometa reaches the internet through it (Plex directly) |

Settings changed on the Stack page are saved in `appdata/goatmediastackarr/goat/settings.json` and win over the template.

**Tracker sites slow through the VPN?** Pick a server near you, prefer WireGuard, and add sites that allow it *without the VPN* in Trackers.
