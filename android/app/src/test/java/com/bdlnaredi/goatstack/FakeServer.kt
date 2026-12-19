package com.bdlnaredi.goatstack

import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import okio.Buffer
import java.time.LocalDate
import java.time.ZoneOffset

/**
 * A pretend GoatMediaStackarr server for the screenshot tests. Its answers have the same shape as the real
 * server's (ui/server.js), so the screens are tested against what they will really receive.
 */
class FakeServer(private val server: MockWebServer) : Dispatcher() {
    @Volatile var signedIn = true
    @Volatile var admin = true
    /** The newest release the pretend server reports; empty means none is known. */
    @Volatile var latest = ""
    val calls = java.util.concurrent.CopyOnWriteArrayList<String>()
    /** Calls the app made that the pretend server does not know: each one is a mistake in the app (or here). */
    val misses = java.util.concurrent.CopyOnWriteArrayList<String>()

    private fun img(n: Int) = server.url("/img/p${(n - 1) % 12 + 1}.png").toString()
    private fun json(body: String, code: Int = 200) = MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(body)
    private fun png(name: String): MockResponse {
        val bytes = javaClass.getResourceAsStream("/shots/$name")?.readBytes() ?: return MockResponse().setResponseCode(404)
        return MockResponse().setHeader("Content-Type", "image/png").setBody(Buffer().write(bytes))
    }
    private fun day(plus: Long, hour: Int = 20) = LocalDate.now().plusDays(plus).atTime(hour, 0).atOffset(ZoneOffset.UTC).toString()

    private val titles = listOf("Northwind", "The Last Harbor", "Glass City", "Ember Falls", "Quiet Orbit", "Riverside", "Neon Saints", "The Deep",
        "Paper Moon", "Stormline", "Velvet Road", "Iron Bloom")

    override fun dispatch(request: RecordedRequest): MockResponse {
        val path = request.path ?: "/"
        calls.add("${request.method} $path")
        val p = path.substringBefore('?')
        return when {
            p.startsWith("/img/") -> png(p.removePrefix("/img/"))
            p.startsWith("/api/jellyfin/") && p.endsWith("/img") -> png("p${(path.length % 12) + 1}.png")
            p == "/api/me" -> json(me())
            p == "/api/login" -> json("""{"user":{"id":"u1","name":"Ann","role":"admin"}}""").also { signedIn = true }.setHeader("Set-Cookie", "sid=abc123; HttpOnly; Path=/")
            p == "/api/plexlogin/start" -> json("""{"ticket":"t1","url":"https://app.plex.tv/auth#?code=x"}""")
            p == "/api/services" -> json(SERVICES)
            p == "/api/jellyfin/j1/now" -> json("""{"cont":[{"title":"Glass Meridian","sub":"2024","thumb":"m1","key":"m1","progress":0.37},{"title":"Harbor Lights","sub":"S02E05 Low Tide","thumb":"s1","key":"e5","progress":0.0,"next":true}],"sessions":[],"recent":[{"title":"Quiet Orbit","sub":"2026","thumb":"m2","key":"m2"}],"server":"srv1"}""")
            p == "/api/media/item" -> json("""{"sid":"j1","app":"jellyfin","appName":"Jellyfin","key":"m1","kind":"movie","title":"Glass Meridian","sub":"2024","year":2024,"summary":"A city made of glass, and the night it starts to crack.","thumb":"m1","duration":7200,"progress":0.37,"watched":false,"genres":["Sci-Fi","Drama"],"rating":"PG-13","studio":"Northlight","showKey":"","seasons":[],"episodes":[],"next":null,"may":true,"machine":"","server":"srv1"}""")
            p == "/api/live" -> MockResponse().setHeader("Content-Type", "text/event-stream").setBody("retry: 3000\n\ndata: ${live()}\n\n")
            p == "/api/upcoming" -> json(upcoming())
            p == "/api/requests" -> json(requests())
            p == "/api/requests/voting" -> json("""{"on":true,"auto":3}""")
            p == "/api/ratiokeeper" -> json("""{"on":true,"prowlarr":true,"keep":true,"prowlarrHere":true,"trackers":[{"site":"iptorrents.com","name":"IPTorrents","ratio":2.0,"min":1.0,"buffer":475000000000,"up":949000000000,"down":473000000000,"status":"good","advice":"Download freely"},{"site":"torrentleech.org","name":"TorrentLeech","ratio":1.05,"min":1.0,"buffer":13900000000,"up":282000000000,"down":268000000000,"status":"danger","advice":"Freeleech only, and keep seeding everything"}]}""")
            p == "/api/me/langs" -> json("""{"audio":["hi","en"],"subs":"","all":[{"code":"en","name":"English"},{"code":"hi","name":"Hindi"}]}""")
            p == "/api/me/history" -> json("""{"count":12,"last":{"at":1765000000000,"kind":"letterboxd","titles":20,"found":12},"trakt":false}""")
            p == "/api/me/limits" -> json("""{"n":0,"movies":3,"tv":2,"days":7,"left":{"all":null,"movie":2,"tv":2},"next":0}""")
            p == "/api/leaving" -> json("""{"rules":{"on":true,"warn":7},"list":[{"key":"movie:701","tv":false,"title":"Copper Valley","year":2019,"poster":"/img/p3.png","size":42000000000,"why":"Not watched for 400 days","at":${System.currentTimeMillis() + 4 * 86_400_000L}}],"kept":[]}""")
            p == "/api/leaving/keep" -> json("""{"kept":true}""")
            p == "/api/gaps" -> json("""{"auto":false,"shows":[{"sid":"s1","seriesId":7,"title":"Harbor Lights","year":2022,"tmdb":0,"ended":false,"poster":"/img/p5.png","seasons":[{"season":2,"kind":"gap","have":7,"aired":8,"missing":[{"id":71,"n":7}],"text":"S02: 1–6, 8 here, 7 missing"}]}]}""")
            p == "/api/gaps/search" -> json("""{"n":1}""")
            p == "/api/gaps/auto" -> json("""{"auto":true}""")
            p == "/api/pipeline" && request.requestUrl?.queryParameter("sid") != null -> json("""{"stage":"downloading","progress":0.4,"parts":[{"stage":"downloading","n":1,"line":"S01E02"}],"eps":{}}""")
            p == "/api/pipeline" -> json("""{"counts":{"problem":1,"downloading":1,"searching":1,"missing":2},"items":[{"key":"s1:2","sid":"s1","kind":"tv","id":2,"title":"Night Shift","stage":"problem","problem":"No files found are eligible for import","parts":[{"stage":"problem","n":1,"line":"S01E01"}]},{"key":"s1:1","sid":"s1","kind":"tv","id":1,"title":"Harbor Lights","year":2019,"stage":"downloading","progress":0.64,"eta":"00:12:00","parts":[{"stage":"downloading","n":1,"line":"S04E06"},{"stage":"missing","n":3,"line":"S02E06–E08"}]},{"key":"r1:5","sid":"r1","kind":"movie","id":5,"title":"Quiet Machines","year":2026,"stage":"searching","parts":[]}]}""")
            p == "/api/scores" -> json("""{"imdb":8.4,"imdbVotes":120345,"rt":91,"mc":77,"via":"omdb","omdb":true}""")
            p == "/api/catchup" -> json("""{"last":{"season":1,"number":3,"title":"The Lighthouse"},"at":1765000000000,"ago":"3 weeks ago","recap":[{"season":1,"number":2,"title":"Fog","overview":"The fog rolls in."},{"season":1,"number":3,"title":"The Lighthouse","overview":"Mara climbs the tower."}],"next":{"season":1,"number":4,"title":"Low Tide"}}""")
            p == "/api/festival" -> json("""{"on":true,"id":"diwali","name":"Diwali","emoji":"🪔","line":"Diwali in 3 days","have":[{"type":"movie","id":501,"title":"Festival of Lights","year":"2019","poster":"/img/p4.png","available":5,"inLib":true}],"more":[{"type":"movie","id":502,"title":"Diya","year":"2023","poster":"/img/p5.png"}]}""")
            p == "/api/switch" && request.method == "GET" -> json("""{"on":true,"list":[{"id":"u2","name":"Ravi","kids":false,"pin":true},{"id":"u3","name":"Chhotu","kids":true,"pin":false}]}""")
            p == "/api/switch" -> json("""{"user":{"id":"u2","name":"Ravi","role":"user"}}""")
            p == "/api/watchsettings" -> json("""{"switcher":true,"kidsNoPin":true,"festivals":true,"newSeason":{"on":true,"auto":false},"festival":{"name":"Diwali","line":"Diwali in 3 days"}}""")
            p == "/api/newseason/check" -> json("""{"found":[{"title":"Harbor Lights","season":3}]}""")
            p == "/api/listsettings" -> json("""{"omdb":{"on":true,"hint":"••••ab12"},"anilist":"12345"}""")
            p == "/api/me/spoilers" -> json("""{"spoilerFree":true}""")
            p == "/api/wheretowatch" -> json("""{"region":"IN","link":"","services":[{"id":8,"name":"Netflix","logo":""},{"id":122,"name":"JioHotstar","logo":""}],"mine":["Netflix"],"ask":true}""")
            p == "/api/logins" -> json("""{"list":[{"site":"torrentday.com","name":"TorrentDay","days":89,"url":"https://torrentday.com","last":${System.currentTimeMillis() - 85 * 86_400_000L},"left":4}],"suggest":[]}""")
            p == "/api/logins/done" -> json("""{"site":"torrentday.com","left":89}""")
            p == "/api/freeleech" -> json("""{"cfg":{"on":true,"minPct":90,"max":40},"prowlarr":true,"trackers":[{"id":3,"name":"AvistaZ","on":true,"n":50,"pct":98,"took":6,"checked":${System.currentTimeMillis()}}],"log":[]}""")
            p == "/api/energy" -> json("""{"cfg":{"on":true,"currency":"₹"},"now":{"hours":{"busy":40,"idle":210,"sleep":120},"kwh":13.2,"cost":105.6,"savedCost":40.3,"currency":"₹","monthCost":190.1},"last":null,"sleepOn":true}""")
            p == "/api/report" -> json("""{"key":"2026-11","name":"November 2026","partial":false,"text":"November 2026\nAdded: 4 movies, 31 episodes.\nWatched: 62 hours, 140 plays.\nElectricity: about 24 units, ₹192.","months":["2026-12","2026-11"]}""")
            p == "/api/me/cinema" -> json("""{"on":"weekends","count":1}""")
            p == "/api/preroll" -> json("""{"trailers":[]}""")
            p == "/api/livetv" -> json("""{"lists":[{"id":"l1","name":"India"}],"channels":[{"id":"c1","name":"Aaj Tak","logo":"","group":"News","lang":"Hindi","url":"https://example.com/a.m3u8","list":"l1"},{"id":"c2","name":"Cartoon Fun","logo":"","group":"Kids","lang":"English","url":"https://example.com/b.m3u8","list":"l1"}]}""")
            p == "/api/power/wake-info" -> json("""{"mac":"aa:bb:cc:dd:ee:ff","on":true}""")
            p == "/api/surprise" -> json("""{"pool":9,"seen":2,"picks":[{"type":"movie","id":301,"title":"Glass Meridian","year":2024,"poster":"/img/p1.png","overview":"A city made of glass.","runtime":118,"genres":["Sci-Fi"],"rating":7.4}]}""")
            p.startsWith("/api/people/") -> json("""{"following":true,"auto":false}""")
            p.matches(Regex("/api/requests/\\w+/vote")) -> json("""{"id":"r1","title":"Vote","status":"pending","wants":3,"voted":true,"others":true}""")
            p == "/api/storage" -> json("""{"total":1840000000000,"recent":96000000000,"perDay":3200000000,"apps":[{"sid":"r1","name":"Radarr","type":"radarr","bytes":1100000000000,"count":412,"recent":60000000000},{"sid":"s1","name":"Sonarr","type":"sonarr","bytes":740000000000,"count":88,"recent":36000000000}],"top":[{"sid":"s1","id":1,"title":"Harbor Lights","year":2019,"tv":true,"bytes":120000000000,"files":60},{"sid":"r1","id":2,"title":"Glass Meridian","year":2024,"tv":false,"bytes":42000000000,"files":1}],"people":[{"id":"u2","name":"Mira","bytes":310000000000,"count":40}],"disks":[{"name":"Media","path":"/media","total":8000000000000,"free":1800000000000,"fc":{"enough":true,"days":96.5,"perDay":18600000000}}]}""")
            p == "/api/goat/status" -> json(STATUS)
            p == "/api/discover" -> json(discover())
            p == "/api/library" -> json(library(request.requestUrl?.queryParameter("sid") == "r1"))
            p.matches(Regex("/api/series/\\w+/\\d+")) -> json(series())
            p.matches(Regex("/api/qb/\\w+/list")) -> json(torrents())
            p.matches(Regex("/api/sab/\\w+/queue")) -> json(SAB)
            p == "/api/seerr/search" -> json("[" + (1..5).joinToString(",") { i -> """{"mediaType":"${if (i % 2 == 0) "tv" else "movie"}","id":${100 + i},"title":"${titles[i]}","year":"${2018 + i}","overview":"A story about ${titles[i].lowercase()} and the people who live there.","poster":"${img(i + 1)}","status":${listOf(0, 5, 0, 2, 0)[i - 1]}}""" } + "]")
            p == "/api/wanted" -> json("""{"total":42,"items":[""" + (0..7).joinToString(",") { i -> """{"id":${i + 1},"title":"${titles[(i + 1) % 12]}","sub":"S0${1 + i % 3}E0${1 + i}  Chapter ${i + 1}","date":"${day(-i.toLong() * 3)}","poster":"${img(i + 2)}","overview":""}""" } + "]}")
            p == "/api/bazarr/b1/wanted" -> json("""{"total":5,"movies":[{"id":3,"title":"Ember Falls","missing":[{"code":"en","name":"English","forced":false,"hi":false},{"code":"hi","name":"Hindi","forced":false,"hi":false}]}],"episodes":[""" + (0..3).joinToString(",") { i -> """{"id":${10 + i},"seriesId":1,"title":"${titles[i]}","ep":"1x0${i + 1}","name":"Chapter ${i + 1}","missing":[{"code":"en","name":"English","forced":${i == 2},"hi":false}]}""" } + "]}")
            p == "/api/media/l1/library" -> json("""{"missing":3,"items":[""" + (0..8).joinToString(",") { i -> """{"id":${i + 1},"title":"${listOf("Aurora Lines", "The Night Choir", "Velvet Static", "Kilometre Zero", "Saffron Tide", "Hollow Pines", "Neon Ganges", "Paper Kites", "Low Orbit")[i]}","poster":"${img(i + 4)}","monitored":true,"count":${2 + i % 4},"have":${20 + i * 3},"total":${24 + i * 3},"size":${(i + 1) * 900_000_000L}}""" } + "]}")
            p == "/api/libhealth" -> json(HEALTH)
            p == "/api/prowlarr/p2/indexers" -> json(INDEXERS)
            p == "/api/sab/z1/servers" -> json("""[{"name":"news_example_com","displayname":"Newshosting","host":"news.example.com","port":563,"ssl":true,"username":"ann","hasPassword":true,"connections":30,"enable":true,"priority":0},{"name":"block","displayname":"Backup block","host":"bonus.example.net","port":119,"ssl":false,"username":"ann","hasPassword":true,"connections":8,"enable":false,"priority":1}]""")
            p == "/api/tautulli/t1/stats" -> json(stats())
            p == "/api/tautulli/t1/img" -> png("p${(path.length % 12) + 1}.png")
            p == "/api/passkeys" -> json("[]")
            p == "/api/bin" && request.method == "GET" -> json("""{"days":7,"total":21900000000,"items":[{"id":"mabc12345678","kind":"torrent","name":"Ember.Falls.2026.2160p.WEB-DL.x265","by":"Ann","app":"qBittorrent","at":${System.currentTimeMillis() - 7_200_000},"size":15900000000,"until":${System.currentTimeMillis() + 6 * 86_400_000L},"files":3},{"id":"mabc87654321","kind":"title","name":"Quiet Orbit (2026)","by":"Ann","app":"Radarr","at":${System.currentTimeMillis() - 3 * 86_400_000L},"size":6000000000,"until":${System.currentTimeMillis() + 4 * 86_400_000L},"files":1}]}""")
            p == "/api/upgrades" -> json("""{"apps":[{"sid":"r1","name":"Radarr","type":"radarr","total":14,"items":[{"id":7,"title":"Quiet Orbit (2026)","quality":"HDTV-720p","size":3100000000,"wants":"HD-1080p"},{"id":8,"title":"Riverside (2025)","quality":"WEBDL-720p","size":2400000000,"wants":"HD-1080p"}]},{"sid":"s1","name":"Sonarr","type":"sonarr","total":3,"items":[{"id":901,"title":"Paper Moon S01E01","sub":"The storm cuts","quality":"HDTV-720p","size":700000000,"wants":"HD-1080p"}]}]}""")
            p == "/api/upgrades/search" -> json("{}")
            p == "/api/follows" -> json("""{"follows":[{"id":"f1","url":"https://www.imdb.com/list/ls123/","kind":"imdb","name":"Best of 2026","perWeek":5,"mine":true,"count":42,"week":2,"recent":[{"title":"Quiet Orbit"},{"title":"Riverside"}]}]}""")
            p == "/api/party" -> json("""{"parties":[{"id":"abcdef123456","title":"Quiet Orbit","sub":"2026","at":${System.currentTimeMillis() + 900_000},"host":"Ann","mine":false}]}""")
            p == "/api/party/people" -> json("""{"people":[{"id":"u2","name":"Ann"},{"id":"u3","name":"Ravi"}]}""")
            p == "/api/party/find" -> json("""{"items":[{"key":"77","kind":"movie","title":"Quiet Orbit","sub":"2026"}]}""")
            p == "/api/party/abcdef123456" -> json("""{"id":"abcdef123456","sid":"p1","app":"plex","appName":"Plex","managed":false,"machine":"m1","key":"77","title":"Quiet Orbit","sub":"2026","kind":"movie","at":${System.currentTimeMillis() - 60_000},"hostName":"Ann","people":[{"id":"u2","name":"Ann","host":true,"watching":true,"state":"playing","offset":2531000},{"id":"u1","name":"admin","watching":true,"state":"playing","offset":2519000,"behind":12},{"id":"u3","name":"Ravi"}]}""")
            p == "/api/resolve" -> json("""{"type":"movie","id":101}""")
            p == "/api/torrent/add" || p == "/api/torrent/upload" -> json("{}")
            p == "/api/wrapped" -> json("""{"year":2026,"name":"Ann","sid":"t1","watch":{"plays":120,"seconds":450000,"episodes":98,"movies":22,"topShows":[{"title":"Paper Moon","plays":30,"seconds":90000,"thumb":"/library/metadata/1/thumb"}],"topMovies":[],"day":"Saturday","hour":21,"months":[1,2,3,4,5,6,7,8,9,10,11,12],"binge":{"title":"Paper Moon","date":"2026-03-14","episodes":5},"first":null,"devices":["Living Room TV"]},"requests":{"made":4,"ready":3,"movies":2,"shows":2}}""")
            p == "/api/request/estimate" -> json("""{"bytes":3090000000,"minutes":118,"episodes":0,"quality":"HD-1080p","approve":"you","rule":"","left":null,"days":null}""")
            p == "/api/request/options" -> json(if (path.contains("type=tv")) """{"choose":true,"kind":"sonarr","servers":[{"id":0,"name":"Sonarr","isDefault":true,"profiles":[{"id":1,"name":"HD-1080p"}],"folders":[{"path":"/media/tv","free":900000000000}],"profileId":1,"folder":"/media/tv"}]}""" else """{"choose":true,"kind":"radarr","servers":[{"id":0,"name":"Radarr","isDefault":true,"profiles":[{"id":1,"name":"HD-1080p"},{"id":3,"name":"Ultra-HD"}],"folders":[{"path":"/media/movies","free":900000000000}],"profileId":1,"folder":"/media/movies","minAvail":"released"}]}""")
            p == "/api/warnings" -> json("""[{"sid":"s1","app":"Sonarr","type":"sonarr","level":"warn","text":"Indexers unavailable due to failures: Broken Tracker","fix":"indexers"}]""")
            p == "/api/subs" && request.method == "GET" -> json(if (request.requestUrl?.queryParameter("kind") == "series") """{"bazarr":"Bazarr","known":true,"profiles":[{"id":1,"name":"English"},{"id":2,"name":"English + Hindi"}],"profile":1,"have":[],"missing":[],"missingEps":3}""" else """{"bazarr":"Bazarr","known":true,"profiles":[{"id":1,"name":"English"},{"id":2,"name":"English + Hindi"}],"profile":2,"have":[{"code":"en","name":"English"}],"missing":[{"code":"hi","name":"Hindi"}]}""")
            p == "/api/subs" || p == "/api/subs/find" -> json("{}")
            p == "/api/filestatus" -> json("""{"have":true,"folder":"/movies/Quiet Orbit","file":{"path":"/movies/Quiet Orbit/Quiet.Orbit.2024.1080p.mkv","name":"Quiet.Orbit.2024.1080p.mkv","id":7}}""")
            p == "/api/maker" -> json("[]")
            p == "/api/alerts" -> json("""{"events":["playStart","requests"],"meta":{"playStart":{"name":"Playback starts","group":"Playback"},"requests":{"name":"New request","group":"Requests"}},"channels":[{"id":"c1","type":"discord","name":"Family","events":["requests"],"tpl":{},"conds":[]}]}""")
            p == "/api/newsletters" -> json("""{"list":[{"id":"n1","name":"Friday movie night","on":true,"every":"week","day":5,"hour":18,"days":7,"next":1893456000000}]}""")
            p == "/api/me/chats" -> json("""{"telegram":false,"discord":false,"bots":{"telegram":"@goat_bot","discord":""}}""")
            p == "/api/traffic" -> json("""{"days":[${(6 downTo 0).joinToString(",") { i -> """{"date":"${java.time.LocalDate.now().minusDays(i.toLong())}","dl":${(8 + i * 3) * 1_000_000_000L},"ul":${(2 + i) * 1_000_000_000L},"usenet":0}""" }}],"total":{"dl":105000000000,"ul":35000000000},"usenetOn":false}""")
            p == "/api/unraid/u1" -> json(UNRAID)
            p == "/api/users" -> json("""[{"id":"u1","name":"Ann","role":"admin","twofa":true},{"id":"u2","name":"Ravi","role":"user","plex":{"name":"ravi"},"dataLimit":500,"avatar":"/img/p7.png"},{"id":"u3","name":"Mira","role":"user","plex":{"name":"mira"}},{"id":"u4","name":"Leo","role":"user"}]""")
            p == "/api/person" -> json(person())
            p == "/api/faq" -> json("""{"sections":[{"id":"plex-and-tautulli-from-outside-your-home","title":"Plex and Tautulli from outside your home","items":[{"q":"The steps (direct connection, best quality):","blocks":[{"t":"ol","items":[{"text":"**Map port 32400** in the template."},{"text":"**Check Settings → Network in Plex**:","sub":["**LAN Networks**: your home network, for example `192.168.1.0/24`."]}]}]},{"q":"What about Tautulli from outside?","blocks":[{"t":"p","text":"Through GoatMediaStackarr, at `/engines/tautulli`."}]}]}]}""")
            p == "/api/changelog" -> json("""{"current":"0.8.0","versions":[{"version":"0.8.0","date":"2026-10-25","current":true,"items":["A new design in four styles: **Cinema**, **Dashboard**, **Glass** and **Compact**.","*What's new* shows every version's changes."]},{"version":"0.7.0","date":"2026-10-24","items":["The logins made for you can be given your own password."]}]}""")
            p == "/api/inlib" -> json("{}")
            p == "/api/title" -> json(title(request.requestUrl?.queryParameter("type") == "tv"))
            p == "/api/usage" -> json(usage("u1", "Ann", 0))
            p == "/api/notifications" -> json(feed())
            p == "/api/sites" -> json("""[{"id":"w1","name":"IPTorrents","url":"https://iptorrents.com/","vpn":true,"category":"movies","signedIn":true},{"id":"w2","name":"TorrentLeech","url":"https://www.torrentleech.org/","vpn":true,"category":"","signedIn":false},{"id":"w3","name":"TorrentDay","url":"https://www.torrentday.com/","vpn":false,"category":"tv","signedIn":true}]""")
            p == "/api/trackers/search" -> json("[" + listOf(Triple("IPTorrents", 2160, 412), Triple("TorrentLeech", 1080, 230), Triple("TorrentDay", 720, 61), Triple("IPTorrents", 1080, 44)).withIndex().joinToString(",") { (i, x) -> """{"id":"h$i","title":"Dune.Part.Two.2024.${x.second}p.WEB-DL.DDP5.1.Atmos.x265-GROUP","size":${(4 - i) * 3_100_000_000L},"seeders":${x.third},"leechers":${x.third / 7},"indexer":"${x.first}","date":"2026-10-1${i}T10:00:00Z","info":"https://${x.first.lowercase()}.example/details.php?id=${100 + i}","ratio":{"verdict":"${listOf("ok", "avoid", "good", "ok")[i]}","why":["${listOf("", "ratio 1.05 is near the minimum 1: freeleech only", "freeleech: costs no ratio", "")[i]}"]}}""" } + "]")
            p == "/api/notifications/read" -> json("""{"read":9}""")
            p == "/api/updates" -> json("""{"server":"0.3.6","latest":"$latest","url":"https://github.com/bdlnaredi/goatmediastackarr/releases/tag/v$latest","apk":"${if (latest.isEmpty()) "" else "https://github.com/bdlnaredi/goatmediastackarr/releases/download/v$latest/goatmediastackarr.apk"}","serverUpdate":${latest.isNotEmpty()},"notes":"## What changed\n- **Kids profiles**: only what suits their age.\n- Invite links, with a QR code.\n- A home-screen widget with speeds and what is playing.\n- The app in Hindi, Spanish, German and French."}""")
            p == "/api/streaming" -> json("""{"month":"${java.time.YearMonth.now()}","months":[],"defaultGb":100,"wanOnly":false,"resets":${System.currentTimeMillis() + 9 * 86_400_000L},"users":[{"id":"u2","name":"Ravi","profile":true,"bytes":63400000000,"all":63400000000,"wan":21000000000,"limitGb":100},{"id":"u3","name":"Mira","profile":true,"bytes":97100000000,"all":97100000000,"wan":0,"limitGb":100},{"id":"","name":"grandma.plex","profile":false,"bytes":12800000000,"all":12800000000,"wan":12800000000,"limitGb":0},{"id":"u1","name":"Ann","profile":true,"bytes":5100000000,"all":5100000000,"wan":0,"limitGb":0},{"id":"u4","name":"Leo","profile":true,"bytes":0,"all":0,"wan":0,"limitGb":250}]}""")
            p.matches(Regex("/api/users/\\w+/usage")) -> json(usage(p.split('/')[3], "Ravi", 500))
            p == "/api/sessions" -> json("""[{"id":"a1","user":"Ann","device":"GoatStack app on Android","ip":"192.168.1.20","at":1,"seen":${System.currentTimeMillis() - 60_000},"current":true},{"id":"b2","user":"Ann","device":"Chrome on Windows","ip":"192.168.1.12","at":1,"seen":${System.currentTimeMillis() - 7_200_000},"current":false},{"id":"c3","user":"Ann","device":"Safari on iPhone","ip":"10.0.0.4","at":1,"seen":${System.currentTimeMillis() - 400_000_000},"current":false}]""")
            p.matches(Regex("/api/qb/\\w+/meta")) -> json("""{"free":600000000000,"categories":[{"name":"radarr","path":"/downloads/movies"},{"name":"sonarr","path":"/downloads/tv"},{"name":"kids","path":""}],"tags":["4k","keep"]}""")
            p.matches(Regex("/api/rss/\\w+/settings")) -> json("""{"interval":30,"max":50,"on":true,"rules":true}""")
            p == "/api/trackers/indexers" -> json("""[{"id":1,"name":"IPTorrents","protocol":"torrent"},{"id":2,"name":"TorrentLeech","protocol":"torrent"}]""")
            p.matches(Regex("/api/rss/\\w+/feeds")) -> json("""[{"path":"Linux ISOs","name":"Linux ISOs","url":"https://example.org/rss/linux","unread":3,"total":12,"error":false},{"path":"Open films","name":"Open films","url":"https://example.org/rss/films","unread":0,"total":5,"error":false},{"path":"Old tracker","name":"Old tracker","url":"https://old.example.net/rss","unread":0,"total":0,"error":true}]""")
            p.matches(Regex("/api/rss/\\w+/articles")) -> json("[" + (0..9).joinToString(",") { i -> """{"id":"a$i","title":"${listOf("Ubuntu 26.04 LTS desktop amd64", "Fedora 45 Workstation x86_64", "Big Buck Bunny 2160p", "Debian 14.1 netinst", "Sintel 4K remaster", "Tears of Steel 1080p", "Arch Linux 2026.10.01", "Linux Mint 23", "Elephants Dream HD", "openSUSE Tumbleweed")[i]}","date":"${java.time.ZonedDateTime.now().minusHours(i * 5L).format(java.time.format.DateTimeFormatter.RFC_1123_DATE_TIME)}","feed":"${if (i % 3 == 2) "Open films" else "Linux ISOs"}","read":${i > 2}}""" } + "]")
            p.matches(Regex("/api/rss/\\w+/rules")) -> json("""{"rules":[{"name":"Ubuntu releases","enabled":true,"mustContain":"Ubuntu","mustNotContain":"beta","assignedCategory":"kids","lastMatch":"2026-10-12"},{"name":"Open movies in 4K","enabled":false,"mustContain":"2160p","mustNotContain":""}],"feeds":[{"path":"Linux ISOs","url":"https://example.org/rss/linux"}]}""")
            p == "/api/goat/import" -> json("""{"state":"idle"}""")
            p == "/api/logs/sources" -> json("""{"dir":"/config/logs","sources":[{"id":"stack:sonarr","name":"Sonarr","kind":"stack"},{"id":"stack:vpn","name":"VPN","kind":"stack"},{"id":"app:r1","name":"Radarr","kind":"app","type":"radarr"}]}""")
            p == "/api/logs" -> json("""{"failed":[],"at":0,"lines":[{"t":${System.currentTimeMillis() - 600000},"src":"stack:vpn","level":"info","msg":"[vpn] WireGuard is up: 10.2.0.2"},{"t":${System.currentTimeMillis() - 300000},"src":"stack:sonarr","level":"error","msg":"[Error] Import failed, path does not exist"},{"t":${System.currentTimeMillis() - 60000},"src":"app:r1","level":"warn","msg":"Indexer is unavailable due to failures"}]}""")
            p == "/api/suggestions" && request.method == "GET" -> json("""{"repo":"bdlnaredi/goatmediastackarr","names":false,"token":false,"items":[{"id":"s1","title":"Dark mode for the widget","body":"It is very bright at night.","kind":"feature","at":${System.currentTimeMillis() - 3600000},"status":"new","votes":3,"voted":true,"mine":false,"user":"Ravi"},{"id":"s2","title":"Search crashes with an emoji","body":"","kind":"bug","at":${System.currentTimeMillis() - 86400000},"status":"sent","issue":{"number":42,"url":"https://github.com/bdlnaredi/goatmediastackarr/issues/42"},"votes":1,"voted":false,"mine":true,"user":"Ann"}]}""")
            p == "/api/suggestions" || p.startsWith("/api/suggestions/") -> json("""{"id":"s1","votes":2,"voted":false}""")
            p == "/api/releases" -> json("[" + listOf(Triple("2160p WEB-DL", 312, false), Triple("1080p BluRay", 140, false), Triple("720p HDTV", 12, true)).withIndex().joinToString(",") { (i, x) -> """{"guid":"g$i","indexerId":${i + 1},"title":"Ember.Falls.2025.${x.first.replace(' ', '.')}.x265-GROUP","size":${(3 - i) * 4_200_000_000L},"seeders":${x.second},"leechers":${x.second / 9},"indexer":"${listOf("IPTorrents", "TorrentLeech", "NZBgeek")[i]}","quality":"${x.first.substringBefore(' ')}","age":${i * 4 + 1},"rejected":${x.third},"why":"${if (x.third) "Not wanted in profile" else ""}","langs":["English"${if (i == 0) ",\"Hindi\"" else ""}],"link":"${if (i < 2) "https://tracker.example/details.php?id=$i" else ""}","protocol":"${if (i == 2) "usenet" else "torrent"}","group":"GROUP"}""" } + "]")
            p == "/api/rss/download" -> json("""{"added":2,"failed":[]}""")
            p.matches(Regex("/api/rss/\\w+/read")) -> json("{}")
            p == "/api/grab" || p == "/api/goat/stop" || p == "/api/goat/start" || p == "/api/goat/restart" -> json("{}")
            p == "/api/goat/import/check" -> json("""{"kind":"sonarr","total":184,"already":12,"todo":172,"roots":["/tv"],"newRoots":["/media/tv"],"suggest":[["/tv","/media/tv"],["/anime","/media/tv"]],"settings":{"profiles":["Any","HD-1080p","Ultra-HD"],"formats":14}}""")
            p == "/api/foryou" -> json("""{"rows":[{"because":{"type":"movie","id":304,"title":"Quiet Orbit"},"source":"watched","items":[""" + listOf("Paper Kites", "Low Orbit", "Hollow Pines", "Ember Falls").withIndex().joinToString(",") { (i, n) -> """{"type":"movie","id":${500 + i},"title":"$n","year":"${2018 + i}","poster":"${img(i + 3)}","rating":7.${i + 2},"available":0,"inLib":${i == 1}}""" } + "]}]}")
            p == "/api/watchlist" -> json("""{"auto":false,"items":[""" + listOf("Quiet Orbit" to "", "Paper Kites" to "pending", "Northwind" to "approved", "Glass City" to "").withIndex().joinToString(",") { (i, x) -> """{"uid":"u1","type":"${if (i == 3) "tv" else "movie"}","id":${304 + i},"title":"${x.first}","year":"202${i}","poster":"${img(i + 1)}","added":${1000 - i},"inLib":${i == 2 || i == 3},"wanted":false,"request":"${x.second}"}""" } + "]}")
            p == "/api/collection" -> json("""{"id":10,"name":"The Orbit Saga","overview":"Three films about a station at the edge of everything.","poster":"${img(4)}","backdrop":"${server.url("/img/fanart.png")}","seerr":"e1","parts":[""" + listOf("Quiet Orbit", "Low Orbit", "Last Orbit").withIndex().joinToString(",") { (i, n) -> """{"type":"movie","id":${304 + i * 100},"title":"$n","year":"${2021 + i * 2}","poster":"${img(i + 5)}","rating":7.${i},"available":${if (i == 0) 5 else 0},"inLib":${i == 0},"requested":false}""" } + "]}")
            p == "/api/title/episodes" -> json("[" + (1..4).joinToString(",") { e -> """{"season":2,"num":$e,"title":"Chapter $e","date":"2025-0$e-10","aired":true,"has":${e < 3},"monitored":true,"asked":false}""" } + "]")
            p == "/api/heal" -> json("""{"cfg":{"on":true,"stuck":true,"failed":true,"apps":true,"hours":24},"log":[{"at":${System.currentTimeMillis() - 3_600_000},"kind":"queue","app":"Sonarr","title":"Glass.City.S02E06","what":"failed, blocked and searched again"},{"at":${System.currentTimeMillis() - 7_200_000},"kind":"app","app":"Bazarr","title":"Bazarr","what":"stopped answering, restarted"}]}""")
            else -> { misses.add("${request.method} $p"); json("""{"error":"Not in the pretend server: $p"}""", 404) }
        }
    }

    private fun me() = """{"setup":false,"version":"0.3.0","goat":true,"plexLogin":true,"user":${if (signedIn) """{"id":"u1","name":"Ann","role":"${if (admin) "admin" else "user"}","lists":{"tmdb":true,"trakt":true},"plex":{"name":"ann.plex"},"avatar":"/img/p3.png","email":"ann@example.com","notify":"https://ntfy.sh/ann-goat","switcher":true}""" else "null"}}"""

    private fun live(): String {
        val tops = (0..2).joinToString(",") { i -> """{"hash":"h$i","name":"${titles[i + 3]}.2026.2160p.WEB-DL","progress":${listOf(0.72, 0.31, 0.08)[i]},"speed":${listOf(9_400_000, 6_100_000, 2_800_000)[i]},"eta":${listOf(380, 1900, 5400)[i]},"size":${listOf(14_000_000_000, 6_500_000_000, 2_100_000_000)[i]}}""" }
        return """{"t":1,"qb":{"q1":{"dl":18300000,"ul":1250000,"active":3,"conn":"connected","top":[$tops]}},"sab":{"z1":{"speed":5200000,"paused":false,"slots":1,"left":"3.1 GB","timeleft":"0:10:12","jobs":[{"name":"Paper.Moon.S01E04.1080p","pct":46}]}},
            "plex":{"j1":[{"id":"a","user":"Ravi","device":"Living room TV","title":"Glass City","sub":"S02E05 The Tower","kind":"episode","progress":0.42,"thumb":"/Items/1/Images/Primary","state":"playing"},
            {"id":"b","user":"Mira","device":"Phone","title":"Northwind","sub":"2024","kind":"movie","progress":0.81,"thumb":"/Items/2/Images/Primary","state":"playing"}]},
            "health":{"s1":true,"r1":true,"q1":true,"z1":true,"e1":true,"j1":true}}""".replace("\n", "")
    }

    private fun upcoming(): String {
        val cal = (0..9).joinToString(",") { i ->
            val tv = i % 3 != 2
            """{"date":"${if (tv) day((i / 2).toLong(), 18 + i % 4) else LocalDate.now().plusDays((i / 2).toLong()).toString()}","sid":"${if (tv) "s1" else "r1"}","id":${i + 1},"title":"${titles[(i + 2) % 12]}","sub":"${if (tv) "S0${1 + i % 3}E0${2 + i % 7} · Chapter ${i + 2}" else "Movie release"}","poster":"${img(i + 3)}","overview":""}"""
        }
        return """{"calendar":[$cal],"queue":[{"title":"Ember Falls","sub":"Ember.Falls.S01E03.1080p","status":"downloading","timeleft":"00:12:40","progress":0.64,"poster":"${img(4)}","meta":"torrent · qBittorrent"}],"errors":[]}"""
    }

    private fun requests(): String {
        val st = listOf("pending", "pending", "approved", "available", "declined", "approved")
        val stage = listOf("pending", "pending", "downloading", "available", "declined", "importing")
        val who = listOf("Ravi", "Mira", "Ann", "Ravi", "Leo", "Mira")
        return "[" + st.indices.joinToString(",") { i -> """{"id":"r$i","sid":"e1","uid":"u$i","user":"${who[i]}","mediaType":"${if (i % 2 == 0) "movie" else "tv"}","mediaId":${200 + i},"title":"${titles[(i + 5) % 12]}","year":"${2019 + i}","poster":"${img(i + 6)}","status":"${st[i]}","stage":"${stage[i]}","progress":${if (i == 2) 0.64 else null},"wants":${listOf(3, 2, 2, 1, 1, 1)[i]},"eta":"${if (i == 2) "00:12:40" else ""}","where":"${if (i == 3) "Plex" else ""}","at":${System.currentTimeMillis() - (i + 1) * 3_600_000L * (i + 1)}}""" } + "]"
    }

    private fun discover() = "[" + (0..11).joinToString(",") { i -> """{"mediaType":"movie","title":"${titles[(i + 4) % 12]}","year":"${2020 + i % 6}","overview":"","poster":"${img(i + 5)}","rating":${7.0 + (i % 5) * 0.4},"tmdb":${300 + i}}""" } + "]"

    private fun library(movies: Boolean) = "[" + (0..11).joinToString(",") { i ->
        """{"id":${i + 1},"title":"${titles[i]}","year":${2012 + i},"poster":"${img(i + 1)}","fanart":"/img/fanart.png","overview":"When the lights go out across the coast, a lighthouse keeper and her estranged brother have one winter to find out who is sending the signals, and why they began the night their father disappeared.",
            "size":${(i + 1) * 4_300_000_000L},"missing":${if (i % 4 == 1) 3 else 0},"monitored":true,"status":"continuing","genres":["Drama","Mystery","Thriller"],"maker":"${if (movies) "Northlight Pictures" else "HBX"}","profile":"HD-1080p",
            "added":"2026-0${1 + i % 9}-1${i % 9}T10:00:00Z","rating":${7.2 + (i % 4) * 0.4},"runtime":${if (movies) 118 else 52},"cert":"${if (movies) "PG-13" else "TV-14"}","seasons":${if (movies) 0 else 3},"have":${if (movies) (if (i % 4 == 1) 0 else 1) else 24 - (if (i % 4 == 1) 3 else 0)},"total":${if (movies) 1 else 24},"next":"${if (!movies && i == 0) day(2) else ""}"}""".replace("\n", "")
    } + "]"

    private fun series(): String {
        val eps = (1..3).flatMap { s -> (1..8).map { e -> s to e } }.joinToString(",") { (s, e) ->
            val has = s < 3 || e < 5
            """{"id":${s * 100 + e},"season":$s,"num":$e,"title":"Chapter ${(s - 1) * 8 + e}","overview":"The storm cuts the island off. Chapter ${(s - 1) * 8 + e} follows the keeper as she finds the second radio and learns who has been answering it.","runtime":52,"date":"${day((s - 3) * 60L + e * 7L - 20)}","monitored":true,"has":$has,"quality":"${if (has) "WEBDL-1080p" else ""}","size":${if (has) 1_700_000_000 else 0},"aired":${s < 3 || e < 7}}"""
        }
        return """{"id":1,"title":"Northwind","monitored":true,"seasons":[{"n":0,"monitored":false},{"n":1,"monitored":true},{"n":2,"monitored":true},{"n":3,"monitored":true}],"episodes":[$eps]}"""
    }

    private fun person(): String {
        val credits = listOf("Quiet Orbit" to "Mara Quinn", "Paper Kites" to "Iris", "Northwind" to "The Keeper", "Low Orbit" to "Pilot", "Velvet Static" to "Director").withIndex()
            .joinToString(",") { (i, c) -> """{"type":"${if (i == 2) "tv" else "movie"}","id":${304 + i},"title":"${c.first}","year":"${2025 - i * 2}","poster":"${img(i + 3)}","role":"${c.second}","rating":7.${i + 2},"available":${if (i == 1) 5 else 0},"inLib":${i < 2},"crew":${i == 4}}""" }
        return """{"id":9001,"name":"Ana Reyes","photo":"${img(2)}","bio":"Ana Reyes is an invented actor for these pictures. She started on the stage in Lisbon and moved to film in her twenties.","born":"1984-06-02","died":"","place":"Lisbon, Portugal","known":"Acting","seerr":"e1","credits":[$credits]}"""
    }

    private fun title(tv: Boolean): String {
        val cast = listOf("Ana Reyes" to "Mara Quinn", "Tom Okafor" to "Elias", "Lin Park" to "Dr. Hale", "Sam Varga" to "The Keeper", "Ivy Moss" to "June").withIndex()
            .joinToString(",") { (i, c) -> """{"id":${9001 + i},"name":"${c.first}","role":"${c.second}","photo":"${img(i + 2)}"}""" }
        val similar = listOf("Paper Kites", "Low Orbit", "Hollow Pines").withIndex().joinToString(",") { (i, n) -> """{"type":"movie","id":${400 + i},"title":"$n","year":"${2019 + i}","poster":"${img(i + 6)}","rating":7.${i + 1},"available":${if (i == 0) 5 else 0},"inLib":${i == 0}}""" }
        val seasons = if (tv) (1..3).joinToString(",") { """{"n":$it,"episodes":${6 + it * 2},"name":"Season $it","date":"${2021 + it}-03-0$it"}""" } else ""
        return """{"type":"${if (tv) "tv" else "movie"}","id":304,"title":"Quiet Orbit","year":"2025","date":"2025-04-11","tagline":"Some signals should stay unanswered.","overview":"A lone engineer on a dying space station picks up a voice that should not exist, and has three days to decide whether to answer before the station falls out of orbit.",
            "poster":"${img(5)}","backdrop":"${server.url("/img/fanart.png")}","rating":7.9,"runtime":${if (tv) 48 else 121},"genres":["Sci-Fi","Thriller","Drama"],"status":"Released","studio":"Northlight Pictures",
            "cast":[$cast],"similar":[$similar],"seasons":[$seasons],"trailer":"dQw4w9WgXcQ","seerr":"e1","available":0,"library":null,"request":null,"watch":false,"collection":{"id":10,"name":"The Orbit Saga","poster":"${img(4)}"}}""".replace("\n", "")
    }

    private fun feed(): String {
        val now = System.currentTimeMillis()
        val l = listOf(
            listOf("ready", "Ready to watch", "Quiet Orbit is now available on Plex.", "title:movie:304"),
            listOf("request", "New request", "Ravi asked for Neon Saints", "requests"),
            listOf("problem", "VPN not active", "qBittorrent is not using the VPN", "stack"),
            listOf("reqstatus", "Request approved", "Paper Moon will be downloaded.", "title:tv:205"),
            listOf("stream", "Streaming limit reached", "Mira has streamed 100 GB of 100 GB this month.", "users"),
            listOf("download", "Download finished", "Stormline.S03E01.2160p.WEB-DL", "downloads"),
            listOf("update", "GoatMediaStackarr 0.3.8 is out", "You have 0.3.7. On Unraid open the Docker tab and click Update.", "update"),
        )
        return """{"last":9,"read":6,"items":[""" + l.withIndex().joinToString(",") { (i, x) -> """{"id":${9 - i},"at":${now - i * 5_400_000L},"kind":"${x[0]}","title":"${x[1]}","body":"${x[2]}","link":"${x[3]}"}""" } + "]}"
    }

    private fun stream(member: Boolean): String {
        val now = java.time.YearMonth.now()
        val hist = (5 downTo 0).joinToString(",") { i -> """{"month":"${now.minusMonths(i.toLong())}","bytes":${listOf(41, 88, 102, 74, 95, 63)[5 - i] * 1_000_000_000L}}""" }
        return """{"month":"$now","bytes":63400000000,"all":63400000000,"wan":21000000000,"limitGb":${if (member) 100 else 0},"custom":false,"defaultGb":100,"wanOnly":false,"resets":${System.currentTimeMillis() + 9 * 86_400_000L},"history":[$hist]}"""
    }

    private fun usage(id: String, name: String, limit: Int): String {
        val items = (0..4).joinToString(",") { i -> """{"title":"${titles[i + 2]}","year":"${2019 + i}","mediaType":"${if (i % 2 == 0) "tv" else "movie"}","mediaId":${300 + i},"poster":"${img(i + 3)}","size":${(60 - i * 11) * 1_000_000_000L}}""" }
        return """{"id":"$id","name":"$name","requests":{"total":23,"month":4,"approved":19,"pending":2,"declined":2},"reqLimit":${if (limit > 0) """{"n":10,"days":7}""" else "null"},
            "space":{"bytes":412000000000,"items":[$items]},"limitGb":$limit,"stream":${stream(limit > 0)},"watch":[{"days":1,"plays":3,"seconds":9600},{"days":7,"plays":17,"seconds":61200},{"days":30,"plays":58,"seconds":212400},{"days":0,"plays":640,"seconds":2304000}],"devices":3}""".replace("\n", "")
    }

    private fun stats(): String {
        val days = (0..29).joinToString(",") { "\"${LocalDate.now().minusDays((29 - it).toLong())}\"" }
        val plays = (0..29).joinToString(",") { ((it * 7 + 3) % 11 + (if (it % 7 >= 5) 6 else 1)).toString() }
        val top = (0..5).joinToString(",") { i -> """{"title":"${titles[(i + 6) % 12]}","plays":${20 - i * 3},"thumb":"/library/metadata/${i + 1}/thumb"}""" }
        return """{"days":30,"movies":[$top],"tv":[$top],"users":[{"title":"Ravi","plays":64,"seconds":198000},{"title":"Mira","plays":41,"seconds":120000},{"title":"Ann","plays":22,"seconds":70000}],
            "totals":{"plays":127,"seconds":388000},"byDate":{"categories":[$days],"series":[{"name":"TV","data":[$plays]},{"name":"Movies","data":[$plays]}]},
            "history":[""" + (0..5).joinToString(",") { i -> """{"user":"${listOf("Ravi", "Mira", "Ann")[i % 3]}","title":"${titles[i]} - Chapter ${i + 2}","type":"episode","at":${System.currentTimeMillis() - i * 5_400_000L},"player":"${listOf("Living room TV", "Phone", "Chrome")[i % 3]}","pct":${listOf(100, 46, 92, 100, 15, 100)[i]},"thumb":"/library/metadata/${i + 1}/thumb"}""" } + "]}"
    }

    private fun torrents(): String {
        val states = listOf("downloading", "downloading", "stalledDL", "uploading", "stoppedUP", "pausedDL")
        val prog = listOf(0.72, 0.31, 0.08, 1.0, 1.0, 0.55)
        return """{"dl":18300000,"ul":1250000,"alt":false,"torrents":[""" + states.indices.joinToString(",") { i ->
            """{"hash":"${"%040d".format(i)}","tracker":"${listOf("iptorrents.com", "torrentleech.org", "", "iptorrents.com", "hdbits.org", "torrentleech.org")[i]}","name":"${titles[(i + 3) % 12]}.2026.${if (i % 2 == 0) "2160p" else "1080p"}.WEB-DL.x265","state":"${states[i]}","progress":${prog[i]},"dlspeed":${if (i < 2) 9_400_000 - i * 3_300_000 else 0},"upspeed":${if (i == 3) 1_250_000 else 0},"size":${(i + 2) * 3_200_000_000L},"added":${1_760_000_000 - i * 3600},"eta":${listOf(380, 1900, 8640000, 0, 0, 8640000)[i]},"ratio":${listOf(0.0, 0.0, 0.0, 1.42, 2.05, 0.0)[i]},"seeds":12,"peers":4,"category":"${if (i % 2 == 0) "radarr" else "sonarr"}"}"""
        } + "]}"
    }

    companion object {
        const val SERVICES = """[{"id":"l1","type":"lidarr","name":"Lidarr","managed":true},{"id":"b1","type":"bazarr","name":"Bazarr","managed":true},{"id":"p2","type":"prowlarr","name":"Prowlarr","managed":true},{"id":"t1","type":"tautulli","name":"Tautulli","managed":true},{"id":"u1","type":"unraid","name":"Tower"},{"id":"s1","type":"sonarr","name":"Sonarr","managed":true},{"id":"r1","type":"radarr","name":"Radarr","managed":true},{"id":"q1","type":"qbittorrent","name":"qBittorrent","managed":true},{"id":"z1","type":"sabnzbd","name":"SABnzbd","managed":true},{"id":"e1","type":"seerr","name":"Seerr","managed":true},{"id":"j1","type":"jellyfin","name":"Jellyfin","managed":true}]"""
        const val SAB = """{"paused":false,"status":"Downloading","speed":5200000,"slots":2,"left":"3.1 GB","timeleft":"0:10:12","jobs":[{"name":"Paper.Moon.S01E04.1080p.WEB","pct":46,"size":"2.2 GB","left":"0:06:10"},{"name":"Stormline.S03E01.2160p","pct":0,"size":"6.0 GB","left":"0:24:00"}]}"""
        val HEALTH = """[{"id":"s1","name":"Sonarr","type":"sonarr","ok":true,"issues":[{"level":"warn","text":"Indexers unavailable due to failures for more than 6 hours: Cloudy Site"}],"disks":[{"path":"/media","label":"Media library","free":28831900000000,"total":33492300000000},{"path":"/downloads","label":"Downloads","free":29105700000000,"total":33975100000000},{"path":"/config","label":"App data","free":273800000000,"total":482800000000},{"path":"/","label":"Container (Docker image)","free":42300000000,"total":53700000000}],"queue":[{"title":"Stormline.S03E01.2160p","message":"No files found are eligible for import"}],"missing":14},
            {"id":"r1","name":"Radarr","type":"radarr","ok":true,"issues":[],"disks":[],"queue":[],"missing":3},{"id":"p2","name":"Prowlarr","type":"prowlarr","ok":true,"issues":[],"disks":[],"queue":[],"missing":null},
            {"id":"l1","name":"Lidarr","type":"lidarr","ok":false,"error":"Connection refused","issues":[],"disks":[],"queue":[]}]""".replace("\n", "")
        val INDEXERS = """{"health":[],"indexers":[{"id":1,"name":"Torrent Galaxy","protocol":"torrent","enabled":true,"priority":25,"status":"ok"},{"id":2,"name":"Cloudy Site","protocol":"torrent","enabled":true,"priority":25,"status":"failing","until":"2026-10-19T10:00:00Z"},
            {"id":3,"name":"NZBgeek","protocol":"usenet","enabled":true,"priority":20,"status":"ok"},{"id":4,"name":"Old Tracker","protocol":"torrent","enabled":false,"priority":30,"status":"disabled"}]}""".replace("\n", "")
        val UNRAID = """{"host":"Tower","arrayState":"STARTED","used":7400000000,"total":12000000000,"cpu":23.4,"mem":61.2,"uptime":"12 days","cpuInfo":{"brand":"Intel Core i5-12400","cores":6,"threads":12},
            "containers":[{"id":"c1","name":"goatmediastackarr","state":"RUNNING"},{"id":"c2","name":"plex","state":"RUNNING"},{"id":"c3","name":"mediahub","state":"RUNNING"},{"id":"c4","name":"qbittorrentvpn","state":"EXITED"}],
            "disks":[{"name":"parity","role":"Parity","temp":34,"status":"DISK_OK"},{"name":"disk1","role":"Data","temp":36,"status":"DISK_OK"},{"name":"disk2","role":"Data","temp":"*","status":"DISK_OK"},{"name":"cache","role":"Cache","temp":41,"status":"DISK_OK"}],"errors":[]}""".replace("\n", "")
        val STATUS = """{"vpn":{"enabled":true,"state":"up","ip":"185.107.56.12","country":"NL","port":"51234","type":"wireguard"},"container":true,
            "engines":[{"id":"1","key":"sonarr","name":"Sonarr","ok":true,"version":"4.0.15.2941"},{"id":"2","key":"radarr","name":"Radarr","ok":true},{"id":"3","key":"lidarr","name":"Lidarr","ok":true},{"id":"4","key":"prowlarr","name":"Prowlarr","ok":true},{"id":"5","key":"bazarr","name":"Bazarr","ok":true},{"id":"6","key":"qbittorrent","name":"qBittorrent","ok":true},{"id":"7","key":"sabnzbd","name":"SABnzbd","ok":true},{"id":"8","key":"jellyfin","name":"Jellyfin","ok":true,"stopped":true},{"id":"9","key":"seerr","name":"Seerr","ok":false}],
            "wired":{"at":1,"running":false,"steps":{"sonarr":{"ok":true},"radarr":{"ok":true},"prowlarr":{"ok":true},"jellyfin":{"ok":true},"seerr":{"ok":false,"error":"waiting for Jellyfin to be set up first"}}},
            "counts":{"indexers":6,"newsServers":1}}""".replace("\n", "")
    }
}
