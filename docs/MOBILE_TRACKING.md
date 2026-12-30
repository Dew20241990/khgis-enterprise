# Phone tracking

A phone records the route of a collection tour. It is always called **Mobile GPS**: it is not a device fixed in the vehicle.

**State:** server and screens tested; Android application built and signed for testing, **never run on a phone**. Do not announce background tracking before the table at the end is filled in.

## How it works

1. The driver signs in with the ordinary account, chooses the assigned vehicle and an open tour, reads the notice and starts.
2. A foreground service with a permanent notification asks Android for positions. Each one is encrypted and written in the phone's database before anything else, with the phone's own time and a number in its session.
3. The queue is sent in batches of up to 200. The server answers how many were accepted, already known or refused. A position leaves the queue only after that answer.
4. At the end, the phone announces how many positions it recorded. The session stays "to be synchronised" until they have all arrived.

| Situation | What happens |
|---|---|
| No network | Positions wait on the phone and leave when it returns |
| Lost answer, repeated sending | The same session and number are recognised: no duplicate |
| Application closed or phone restarted | The service resumes; the gap is shown on the route, never filled |
| Phone clock wrong | The phone's time is kept, the server adds the time of receipt |
| Session forgotten | An authorised person closes it with a reason |
| Another employee signs in while positions wait | Refused until they are sent |

A gap is more than 3 minutes without a position. A stop is at least 3 minutes within 40 m.

## Rights and privacy

| Right | Default roles |
|---|---|
| Record one's own route | Driver, team leader |
| See vehicles now | System administrator, general, department, fleet and waste managers, operations supervisor |
| Consult history | System administrator, general, department and fleet managers |
| Close a session | System administrator, department and fleet managers |

Nothing is recorded outside a session. The employee sees the notification throughout. Each consultation of a route or export is written with its author and shown under *Who consulted*. The institution must inform employees and set how long routes are kept; Algerian law 18-07 on personal data applies, and its legal service should confirm the formalities. **No automatic deletion is built**: the period must be decided first.

## Installation on a phone

1. Android 8 or later. Install the APK given by the administrator, signed with the institution's key (see [android/README](../android/README.md)).
2. Local certificate: *Settings → Security → Install a certificate → CA certificate*. Without it the application refuses the server.
3. Server address, account, password.
4. Location: *While using the app*, precise. Notifications: allowed. Battery: *Unrestricted*.

Some makers stop services anyway. Names vary by version: Xiaomi and Redmi: *Autostart*, no battery restriction; Huawei and Honor: *App launch*, manual; Samsung: *Never sleeping apps*; Oppo, Realme, Vivo: allow background activity. Lock the application in the recent list.

## Device test

To be done on at least two phones of different makers, on a real drive.

| # | Test | Phone 1 | Phone 2 |
|---|---|---|---|
| 1 | Sign-in with an ordinary account | | |
| 2 | Only assigned vehicle and open tours offered | | |
| 3 | Start, permission questions, notification | | |
| 4 | Positions reach the dashboard | | |
| 5 | Application in the background, 30 min | | |
| 6 | Screen locked, 60 min | | |
| 7 | Network cut 20 min, then restored: nothing missing, nothing twice | | |
| 8 | Application swept away from the recent list | | |
| 9 | Phone restarted during a session | | |
| 10 | Battery saver on | | |
| 11 | End, then complete synchronisation | | |
| 12 | Route compared with the road, battery used per hour | | |
