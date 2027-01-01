# Discord server

A Discord server for the people who watch your Plex, which runs by itself:

| What happens | Done by |
|---|---|
| Someone gets the member role (by hand, or from a payment bot) → a private message asking for their Plex email → an invite to your Plex. Role taken away or they leave → taken off Plex. | **Membarr** ([[Apps]]) |
| `/request` a movie or show, pick it from the posters; a message when it is ready | GoatMediaStackarr's bot |
| `/report` something that does not play right; a message when it is fixed | GoatMediaStackarr's bot |
| `/status`: is the server up | GoatMediaStackarr's bot |
| `/suggest`: something to watch tonight from your Plex, by mood, for the whole family if asked, never above their age level | GoatMediaStackarr's bot |
| A welcome message to each new member with how to set up Plex on their TV, phone or computer | GoatMediaStackarr's bot |
| A weekly digest in #new-on-plex: most watched, new, coming up, leaving soon with **Keep** buttons | GoatMediaStackarr's bot |
| New movies and episodes posted in **#new-on-plex**, with posters | GoatMediaStackarr's bot |
| "Plex is down" and "Plex is back" posted in **#server-status** | GoatMediaStackarr's bot |
| Each person sees only what their role allows (Kids, Teenager, Mature …): libraries, age ratings, labels | GoatMediaStackarr, on plex.tv |

They are **two bots**, each with its own token: Membarr is its own program, and two programs cannot share one bot (each would wipe out the other's commands).

## 1. The invite bot (Membarr)
Set it up as in [[Apps]] → Membarr: turn on *App: Membarr*, make a bot in the [Developer Portal](https://discord.com/developers/applications), turn on **Server Members Intent** and **Message Content Intent**, paste its token and the member role (like *Plex Member*) on the **Stack** page, and add it to your server.

## 2. GoatMediaStackarr's bot
1. In the Developer Portal: **New Application** again (a second one, like *Plex Helper*) → **Bot** → **Reset Token**, copy it. Turn on **Server Members Intent** (for the profiles by role below).
2. In GoatMediaStackarr: **Settings → Alerts → Requests from Telegram and Discord**, paste the token under Discord, **Save**. It shows *Connected*.
3. Press **this link** in that box and add the bot to your Discord server. It asks for the permissions it needs to make the channels.

## 3. Set up the server
Under the bot, **Your Discord server**: pick the server, check the member role (it is filled in from Membarr), and press **Set up my Discord server**. The bot makes a **Plex** category with:

- **#welcome**: everyone can read it, nobody writes. A pinned note explains how to get in, ask for things and report problems.
- **#new-on-plex** and **#server-status**: members read, only the bot posts.
- **#requests** and **#report-a-problem**: members use `/request` and `/report` there (they also work in a private message to the bot).

Only people with the member role see the last four. Nothing is ever deleted: pressing the button again keeps the channels and only sets their permissions again. If the member role does not exist yet in Discord, make it (Server Settings → Roles) and press the button again. Put both bots' own roles above the member role in the list.

The switches there turn on or off: the new-arrival posts, the status posts, the **weekly digest** (pick the day and hour; Sunday 6 pm to start; **Post the digest now** to see it), and the **welcome message** (you can change its text; the first time, people already in the server are not messaged, only people who join after). **Send a test post** checks the bot can post.

The digest's *most watched* part comes from Tautulli; *coming up* from Sonarr and Radarr; *leaving soon* from the space rules, and anyone linked can press **Keep** on a title.

## Who is who
Everything someone asks for from Discord counts as their own request, with their limits and approval, so their Discord has to be linked to their GoatMediaStackarr profile:

- **By itself**: someone Membarr invited, once they have signed in to GoatMediaStackarr with their Plex account (the same email). Their first command links them.
- **By hand**: Settings → Account → Chat apps gives a code; they send `/link CODE` to the bot.

## What each person may watch: profiles by age and role
**Settings → Users → Plex access by age and role.** Each profile says which libraries someone sees, up to which age rating, labels to hide, and whether they may download. It starts with Kids (up to 7), Teenager (up to 15), Young adult (up to 17), Mature, Family and Friends; change, add, remove and order them as you like. **Default** is for everyone else, new people included.

- **Who gets which**: the first profile in the list whose **Discord role** they have (so put Kids above Friends), or the one you pick for them in the list of people, else Default. *Leave alone* keeps GoatMediaStackarr away from someone.
- **Age ratings** are read from your own libraries, whatever kind they are: U, UA, A (India), PG, PG-13, R (US), TV-Y … TV-MA, 12A, 15 (UK) and so on. A film with no rating, or one GoatMediaStackarr does not know, counts as adults only.
- **Make these roles in Discord** creates the profiles' roles, each with its own colour and shown apart in the member list, so you see at a glance who is what. Give people their role in Discord; within 10 minutes their Plex changes.
- **Check who gets what** shows what would change without changing anything. Turn on **Keep everyone's Plex access to their profile** and it is kept right on plex.tv every 10 minutes (and **Apply now**).
- New people: Membarr invites them with only the Default profile's libraries; once they accept the invite, their profile is set.
- **Screens at once** and **highest quality**: a stream past them is stopped, with a message on their screen saying why (pick a lower quality, or stop another screen first). Kids start with 1 screen, Friends with 1 screen up to 1080p.
- **Bedtime**: from and to, on every night or school nights only (Sunday to Thursday evenings). Kids start with 21:00 to 07:00 on school nights. Stopping streams needs Plex Pass on your account.
- `/suggest` never picks above someone's age level.

It needs **Server Members Intent** turned on for GoatMediaStackarr's bot (Developer Portal → your app → Bot) to read everyone's roles. Plex Home users (managed users) are left to Plex's own restrictions. Someone is matched to Discord by the email Membarr invited, or by a profile here with a linked Discord and the same email.

## If the bot keeps losing its connection
It tries again after 15 seconds, then waits twice as long each time, up to 30 minutes, so Discord does not reset its token for logging in too often. A wrong or reset token stops it; paste a new one.

## Charging for access
A payment bot can give the member role, and the rest happens by itself. Plex's terms do not allow charging people for access to your server, and charging for films and shows you do not hold the rights to is against copyright law in most countries, India included.
