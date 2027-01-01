# Discord server

A Discord server for the people who watch your Plex, which runs by itself:

| What happens | Done by |
|---|---|
| Someone gets the member role (by hand, or from a payment bot) → a private message asking for their Plex email → an invite to your Plex. Role taken away or they leave → taken off Plex. | **Membarr** ([[Apps]]) |
| `/request` a movie or show, pick it from the posters; a message when it is ready | GoatMediaStackarr's bot |
| `/report` something that does not play right; a message when it is fixed | GoatMediaStackarr's bot |
| `/status`: is the server up | GoatMediaStackarr's bot |
| New movies and episodes posted in **#new-on-plex**, with posters | GoatMediaStackarr's bot |
| "Plex is down" and "Plex is back" posted in **#server-status** | GoatMediaStackarr's bot |

They are **two bots**, each with its own token: Membarr is its own program, and two programs cannot share one bot (each would wipe out the other's commands).

## 1. The invite bot (Membarr)
Set it up as in [[Apps]] → Membarr: turn on *App: Membarr*, make a bot in the [Developer Portal](https://discord.com/developers/applications), turn on **Server Members Intent** and **Message Content Intent**, paste its token and the member role (like *Plex Member*) on the **Stack** page, and add it to your server.

## 2. GoatMediaStackarr's bot
1. In the Developer Portal: **New Application** again (a second one, like *Plex Helper*) → **Bot** → **Reset Token**, copy it. No intents are needed.
2. In GoatMediaStackarr: **Settings → Alerts → Requests from Telegram and Discord**, paste the token under Discord, **Save**. It shows *Connected*.
3. Press **this link** in that box and add the bot to your Discord server. It asks for the permissions it needs to make the channels.

## 3. Set up the server
Under the bot, **Your Discord server**: pick the server, check the member role (it is filled in from Membarr), and press **Set up my Discord server**. The bot makes a **Plex** category with:

- **#welcome**: everyone can read it, nobody writes. A pinned note explains how to get in, ask for things and report problems.
- **#new-on-plex** and **#server-status**: members read, only the bot posts.
- **#requests** and **#report-a-problem**: members use `/request` and `/report` there (they also work in a private message to the bot).

Only people with the member role see the last four. Nothing is ever deleted: pressing the button again keeps the channels and only sets their permissions again. If the member role does not exist yet in Discord, make it (Server Settings → Roles) and press the button again. Put both bots' own roles above the member role in the list.

The two switches there turn the new-arrival posts and the status posts on or off; **Send a test post** checks the bot can post.

## Who is who
Everything someone asks for from Discord counts as their own request, with their limits and approval, so their Discord has to be linked to their GoatMediaStackarr profile:

- **By itself**: someone Membarr invited, once they have signed in to GoatMediaStackarr with their Plex account (the same email). Their first command links them.
- **By hand**: Settings → Account → Chat apps gives a code; they send `/link CODE` to the bot.

## If the bot keeps losing its connection
It tries again after 15 seconds, then waits twice as long each time, up to 30 minutes, so Discord does not reset its token for logging in too often. A wrong or reset token stops it; paste a new one.

## Charging for access
A payment bot can give the member role, and the rest happens by itself. Plex's terms do not allow charging people for access to your server, and charging for films and shows you do not hold the rights to is against copyright law in most countries, India included.
