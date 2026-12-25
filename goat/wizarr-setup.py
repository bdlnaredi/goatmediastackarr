#!/usr/bin/env python3
"""Sets the built-in Wizarr up, so nobody has to click through its first visit.

Run by GoatMediaStackarr (ui/server.js: wizarrAuto) with Wizarr's own Python, in Wizarr's folder, as the user the
apps run as. Uses Wizarr's own models (the version installed), without starting Wizarr itself.

It only adds what is missing, and never changes what someone set up by hand:
  - the admin account, when Wizarr has none yet (the login is shown on the Stack page)
  - each of your media servers (Plex, Jellyfin, Emby) that Wizarr does not have, with its libraries
  - the API key GoatMediaStackarr uses (only its checksum is stored, as Wizarr does)

Input: environment variable WZ, JSON {user, pass, key, servers: [{type, name, url, key, external}]}.
Output: one line of JSON on stdout: {admin, servers: [...added], key, warn: [...]}.
"""
import hashlib
import json
import os
import sys

WIZARR = os.environ.get("WIZARR_DIR", "/opt/wizarr")
os.chdir(WIZARR)
sys.path.insert(0, WIZARR)
cfg = json.loads(os.environ.get("WZ") or "{}")
out = {"admin": "", "servers": [], "key": "", "warn": []}


def done(code=0):
    print(json.dumps(out), flush=True)
    # Wizarr's modules may leave threads behind: leave at once.
    os._exit(code)


try:
    from flask import Flask
    from app.extensions import db
    import app.config as wconf
    from app.models import AdminAccount, ApiKey, MediaServer, Settings
except Exception as e:  # noqa: BLE001
    out["warn"].append(f"Wizarr could not be read: {e}")
    done(1)

app = Flask("goat-wizarr-setup")
app.config["SQLALCHEMY_DATABASE_URI"] = getattr(wconf, "BaseConfig", None) and getattr(wconf.BaseConfig, "SQLALCHEMY_DATABASE_URI", None) \
    or f"sqlite:///{wconf.DATABASE_DIR / 'database.db'}"
app.config["SQLALCHEMY_TRACK_MODIFICATIONS"] = False
db.init_app(app)

with app.app_context():
    # ---- the admin account ----
    admin = AdminAccount.query.first()
    if admin:
        out["admin"] = "kept"
    elif cfg.get("user") and cfg.get("pass"):
        admin = AdminAccount()
        admin.username = str(cfg["user"]).strip().lower()
        admin.set_password(cfg["pass"])
        # Wizarr's first-visit check reads this setting.
        st = Settings.query.filter_by(key="admin_username").first()
        if st:
            st.value = admin.username
        else:
            db.session.add(Settings(key="admin_username", value=admin.username))
        db.session.add(admin)
        db.session.commit()
        out["admin"] = "made"

    # ---- the media servers ----
    have = [(m.server_type, (m.url or "").rstrip("/")) for m in MediaServer.query.all()]
    for sv in cfg.get("servers") or []:
        t, url = sv.get("type"), (sv.get("url") or "").rstrip("/")
        if not t or not url or not sv.get("key"):
            continue
        # Already there (by address), or one of that kind set up by hand with another address: left alone.
        if (t, url) in have or any(h[0] == t for h in have):
            continue
        m = MediaServer(name=sv.get("name") or t.title(), server_type=t, url=url, api_key=sv["key"])
        if sv.get("external") and hasattr(m, "external_url"):
            m.external_url = sv["external"]
        if hasattr(m, "verified"):
            m.verified = True
        db.session.add(m)
        db.session.commit()
        have.append((t, url))
        out["servers"].append(m.name)
        # Its libraries, as Wizarr's own "Scan libraries" would (the functions differ between Wizarr versions).
        try:
            import importlib
            # The media server clients register themselves when imported (Wizarr imports them as it starts).
            for mod in ("plex", "jellyfin", "emby"):
                try:
                    importlib.import_module("app.services.media." + mod)
                except Exception:  # noqa: BLE001
                    pass
            from app.services.media import service as ms
            if hasattr(ms, "scan_libraries_for_server") and hasattr(ms, "upsert_scanned_libraries"):
                res = ms.scan_libraries_for_server(m)
                scan, auth = res if isinstance(res, tuple) else (res, True)
                ms.upsert_scanned_libraries(m, scan, authoritative=auth)
                db.session.commit()
            else:
                from app.models import Library
                client = ms.get_client_for_media_server(m)
                libs = client.libraries()
                for ext, name in (libs.items() if isinstance(libs, dict) else [(n, n) for n in libs]):
                    if not Library.query.filter_by(external_id=str(ext), server_id=m.id).first():
                        db.session.add(Library(external_id=str(ext), name=name, enabled=True, server_id=m.id))
                db.session.commit()
        except Exception as e:  # noqa: BLE001
            db.session.rollback()
            out["warn"].append(f"the libraries of {m.name} were not read ({e}); press Scan libraries in Wizarr")

    # ---- the API key for GoatMediaStackarr ----
    if cfg.get("key") and admin:
        h = hashlib.sha256(str(cfg["key"]).encode("utf-8")).hexdigest()
        k = ApiKey.query.filter_by(key_hash=h).first()
        if k:
            if hasattr(k, "is_active") and not k.is_active:
                out["key"] = "turned off in Wizarr"
            else:
                out["key"] = "kept"
        else:
            k = ApiKey(name="GoatMediaStackarr", key_hash=h, created_by_id=admin.id)
            if hasattr(k, "is_active"):
                k.is_active = True
            db.session.add(k)
            db.session.commit()
            out["key"] = "made"

done(0)
