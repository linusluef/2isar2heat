# 2Isar2Heat

A 2.5D top-down action game set in Munich (Frauenkirche to Allianz Arena), built for iPad and tablets. It runs in the browser and installs like an app. There is one global online lobby for everyone.

**Play:** `https://<your-github-name>.github.io/2isar2heat/`

## Put it online with GitHub Pages (works from the iPad)

No build tools are needed. GitHub Pages serves the files exactly as they are.

1. **Unzip.** In the Files app, tap `2isar2heat.zip`. You get a folder called `2isar2heat` with 24 files.
2. **Create the repository.** On github.com, tap **+ → New repository**.
   - Name: `2isar2heat`
   - Visibility: **Public** (Pages is free for public repositories)
   - Tap **Create repository**.
3. **Upload the files.** On the new repository page, tap **uploading an existing file** (or **Add file → Upload files**).
   - Tap **choose your files**, open the `2isar2heat` folder and tap **Select**.
   - Select **all** files, tap **Open**, wait for the upload to finish, then tap **Commit changes**.
   - The files must sit at the top level of the repository, next to `index.html`, not inside a subfolder.
4. **Switch on Pages.** Go to **Settings → Pages**.
   - Source: **Deploy from a branch**.
   - Branch: **main**, folder: **/ (root)**.
   - Tap **Save**.
5. **Wait for the build.** GitHub builds and deploys the site by itself, which takes 1–2 minutes. Under **Actions** you will see "pages build and deployment" with a green tick when it's done. **Settings → Pages** then shows the link, for example `https://linusluef.github.io/2isar2heat/`.
6. **Install it on the iPad.** Open the link in Safari. Instead of the game you see an install screen: tap **Share → Zum Home-Bildschirm → Hinzufügen**, then start the game from the new icon. It now runs full screen like an app, without browser bars.

### Sharing the link with friends

Send the Pages link as it is. On phones and tablets the game **only runs as an installed app**. Opened in the browser, it shows an install screen in German instead of the game. The screen has no close button, and the game does not load behind it.

| Device | What the install screen does |
|---|---|
| Android (Chrome, Edge) | A **Jetzt installieren** button installs the app in one tap. Then start it from the home screen. |
| Android (other browsers, or no prompt) | Step-by-step instructions for the browser menu (Samsung Internet and Firefox included). |
| iPhone / iPad | Step-by-step instructions: Teilen → Zum Home-Bildschirm → Hinzufügen, with an arrow pointing to the share button. In apps like Instagram it first asks you to open the link in Safari. |
| Computer | Not gated: the game runs in the browser as before. |

- The one-tap install on Android needs the HTTPS link from GitHub Pages; it does not appear on a local test server.
- On iPhone and iPad, the installed app keeps its own save and settings, separate from Safari. Log in with your account to bring your progress over.

**Updating later:** upload the changed files again with the same names, so they overwrite the old ones. Pages redeploys automatically, and the app loads the new version the next time it starts.

- **Do not upload `config.js` again** if you have already put your Firebase keys into it. The zip contains an empty one that would overwrite yours.
- For this update, also upload the new file `install.js`.

## Accounts: keep your progress on every device (one-time, about 10 minutes)

The game works without this, but then progress stays on the device. Your money, weapons, armour, cars and their upgrades, homes, outfit, missions and stats can still be carried over with a **save code** (start screen → "Spielstand-Code erstellen" / "Code eingeben").

For real accounts with name and password, connect a free Firebase project. All of this works in Safari on the iPad:

1. Open **console.firebase.google.com** and sign in with a Google account.
2. **Create a project:**
   - Name: `2isar2heat`
   - Google Analytics: off
3. **Turn on logins:** go to **Build → Authentication → Get started → Sign-in method → Email/Password**. Switch on the first toggle and tap **Save**.
4. **Create the database:** go to **Build → Firestore Database → Create database**.
   - Location: e.g. `eur3 (Europe)`
   - **Start in production mode**, then **Create**.
5. **Lock the database to each player's own save:** in Firestore, open the **Rules** tab, replace everything with the rules below and tap **Publish**:

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /players/{uid} {
         allow read, write: if request.auth != null && request.auth.uid == uid;
       }
     }
   }
   ```

6. **Get the two keys:**
   - Tap the **gear → Project settings**, then under **Your apps** tap the **`</>` (Web)** icon.
   - Give it any nickname and tap **Register app**.
   - From the code that appears, copy the values of `apiKey` and `projectId`.
7. **Paste them into the game:**
   - In your GitHub repository, open `config.js` and tap the **pencil** icon.
   - Paste both values between the quotes.
   - Tap **Commit changes**.
   - After 1–2 minutes the start screen shows a login.

Players log in with any **name and password** (at least 6 characters). Using an e-mail address also works.

- A name-only account has no password reset, so write the password down.
- The `apiKey` is meant to be public. The rules from step 5 make sure every player can only read and write their own save.

**Important when updating the game later:** do **not** upload `config.js` again, or your keys will be overwritten. Leave it out, or fill it in again.

## Homes, paint shops and the map

- **Homes (house symbol):** there is a free starter flat in the Lehel and five homes for sale:

  | Home | Price |
  |---|---|
  | Giesing | $2,500 |
  | Westend | $5,000 |
  | Haidhausen | $9,000 |
  | Olympiadorf | $15,000, pays rent |
  | Bogenhausen | $30,000, pays rent |

  Buy one at its front door. Owning a home gives you:
  - **Safety:** you are safe at home. The police lose you when you go inside, unless they are right behind you, and other players can't hurt you there.
  - **Respawn:** you wake up at your main home.
  - **Garage:** cars parked in the marked garage next to it are kept.
  - **Wardrobe:** change your outfit colour.
- **Paint shop (spray can):** a new colour costs $250 and clears your wanted level.
- **Garage (wrench):** repairs and tuning.
  - **Looks (Optik):** the Werkstatt also sells visual parts for normal cars (not for motorbikes, vans, trucks, buses, tanks or aircraft). Each part changes the car's model, stays on the car and is saved with it in your garage. Other online players still see the car without them.

    | Part | Price |
    |---|---|
    | Heckspoiler (small lip on the boot) | $300 |
    | GT-Heckflügel (big wing on struts) | $650 |
    | Bodykit (front splitter, side skirts, fender flares, rear diffuser) | $900 |
    | Rennstreifen (two stripes over bonnet, roof and boot; white or black depending on the paint) | $250 |
    | Felgen Schwarz matt / Felgen Gold | $200 / $350 |
    | Getönte Scheiben | $150 |
    | Unterbodenbeleuchtung Blau / Pink (glows under the car, brightest at night) | $400 |
    | Optik zurückbauen (removes all looks, keeps the tuning) | $50 |
- **Map (tap the minimap, or K):** full-screen map with a legend. Tap to set a waypoint, and a GPS route shows on the minimap. Missions get a route automatically.

## Vehicles, side jobs and extras

- **New vehicles**, each handling differently:

  | Vehicle | Handling |
  |---|---|
  | Motorrad | Very quick and nimble, leans into corners; you fly off it in a hard crash |
  | SUV | Heavy, pushes other cars aside |
  | Supersportwagen | Fastest car in the city. One always stands parked at three spots when you come by: near the BMW-Welt, in the Lehel by the Prinzregentenstraße and in Bogenhausen; now and then one also drives in traffic or stands in a car park |
  | MVG-Bus | Long and slow, wide turns |
  | Bierlaster | Heavy truck |
  | Krankenwagen, Feuerwehr | Sirens, side jobs by button |
  | Polizei-SUV | Used by the police from 3 stars |

- **Side jobs:** these vehicles can simply be driven (or stolen) like any other. To work, tap the green **▶ … starten** button above the driving buttons. It turns into **■ Schicht beenden**, which ends the shift and shows how many jobs you did. Getting out also ends the shift.
  - **Keyboard:** J. **Controller:** right stick click (R3).
  - The button is hidden while a story mission is running.

  | Vehicle | Where to find it | Job |
  |---|---|---|
  | Krankenwagen | Klinik (cross symbol) | Pick up injured people and bring them to the clinic |
  | Feuerwehr | Feuerwache (flame) | Put out burning cars: hold **Wasser** |
  | Bus | Busdepot (bus symbol) | Serve the stops and hold still at each one |
  | Bierlaster | Brauerei (mug) | Deliver barrels to beer gardens without crashing |
  | Taxi | Street traffic | Pick up waving passengers |

  In emergency vehicles and police cars, the horn button switches the siren on and off.
- **Stealing parked cars:** breaking in takes a moment (bar "AUFBRECHEN"), and some cars set off their alarm, which attracts nearby police.
- **Police helicopter:** from 3 stars a helicopter hunts you with a searchlight, and from 4 stars it shoots.
  - **Shooting it down:** bullets now fly in 3D and the aim assist also locks onto targets in the air, so you can hit the helicopter from the ground. A downed helicopter spins, falls and explodes where it lands.
  - **Next helicopter:** it only comes after about 75 seconds, even if you still have 3–5 stars.
  - **It has to see you:** its view reaches about 60 m (less in rain), and buildings block it. It also can't see you under trees in a park (on foot, on a motorbike or driving slowly) or inside your home or garage.
  - **When it loses you:** the searchlight stops following you and sweeps the streets. The helicopter circles where you were last seen, slowly widening the search, and it only shoots while it can see you.
  - **Escaping:** break its line of sight between tall buildings or under trees, then get away while it searches. A message tells you when it has lost you or found you again.
- **Shooting at aircraft:** airliners have a hitbox too (fuselage and wings). Shooting at one gives you at least 2 stars. A destroyed one breaks up, falls and burns, and the police come with everything (4 stars). That flight is skipped, and the next one flies normally. Online, everyone sees it go down. Flying your own aircraft into an airliner destroys both.
- **Visible damage on cars:** crashes now bend the body where they hit it. The front or back gets pushed in and the bonnet buckles, doors get dented, the paint is scraped dark and windows shatter. Bullets leave small dents, and explosions dent all sides. A repair at the workshop makes the car like new again.
  - **Fists and weapons:** you can damage cars on foot. A punch does a little damage, a baseball bat more, and guns and explosives a lot. Hitting a parked car can set off its alarm.
- **Stunt jumps:** 8 yellow-black ramps around the city. Each jump pays by distance and air time, and the first jump off each ramp pays an extra $500.
- **Hidden packages:** 30 Weißwurst-Tüten are hidden around the city. Each pays $100, and all 30 pay $10,000. Progress is shown in the pause menu.
- **New weapons (gun shop):** baseball bat, rifle (long range) and Molotov cocktails.
- **Sprinting:** push the joystick all the way for a moment, or hold Shift (keyboard) or B (controller). The blue bar shows your stamina.
- **Livelier squares:** Marienplatz has the Mariensäule, the Fischbrunnen, café terraces, benches, pigeons and tourists. From 20 November to 24 December there is a Christkindlmarkt with a big lit tree. Odeonsplatz, Viktualienmarkt, Stachus and Kaufingerstraße got the same treatment.

## Police, health and bodies

- **Witnesses:** you only get a wanted level if someone sees the crime. Police officers see about 45 m, passers-by about 22 m, and both need a clear line of sight. A passer-by first has to call the police, which takes a few seconds.
- **Slower stars:** the wanted level rises gradually. From 2 stars on it climbs at half speed, so reaching 3 stars now takes as much as 4 stars used to. 5 stars is rare and brings the military (see below).

  | Stars | What happens |
  |---|---|
  | 1–2 | Patrol cars, officers on foot |
  | 3 | Police helicopter with searchlight, officers shoot, Polizei-SUVs |
  | 4 | The helicopter shoots too, roadblocks |
  | 5 | Military: trucks with soldiers (machine guns) and up to two tanks |
- **Getting away:**
  - Patrol cars are no faster than an ordinary saloon. At low wanted levels they chase more cautiously (80 % of their top speed at 1 star, rising to full speed at 4–5 stars), so a sports car, a motorbike or clever driving gets you away.
  - Officers only know where you are while one of them can see you. Once you are out of sight they drive to where you were last seen and then search the streets around it.
  - **Off the street:** if you were last seen away from the road (a backyard, a park, a square, between buildings), officers get out of their car and search there on foot for about half a minute. They walk to random spots around where you were last seen, not straight to you. If they spot you they chase you, otherwise they go back to their car. Hiding is still possible, but leaving the road is no longer an automatic escape.
  - Patrol cars no longer wait forever at a dead end. They move on to the next search point.
  - **Stealing a police car** gives you at least 2 stars straight away, even without witnesses, because the car reports its position.
  - Stay unseen long enough and you lose a star (about 9 seconds at 1 star, 16 seconds at 5 stars).
  - **Shooting range against aircraft:** officers only fire at you in the air when you are within about 45 m (soldiers about 60 m, the police helicopter about 70 m, measured in 3D), and their bullets don't fly much further than you. High up you are out of reach of guns on the ground, though tanks and interceptors are another matter. Tanks can't aim their gun steeply upwards.
  - **In the air:** the police track you on radar. As long as you fly higher than about 25 m above the ground, you keep your stars. Only flying low (and then slower than on the ground) or landing and hiding loses them.
  - **On-board guns count as gunfire:** firing the helicopter MG or the fighter jet's cannon near people or traffic gets you wanted, and while you are wanted it keeps the police on you.
- **Military at 5 stars:**
  - **Soldiers:** olive trucks bring three soldiers each. They keep their distance and fire machine-gun bursts. At most about 8 soldiers are out at once.
  - **Tanks:** up to two tanks hunt you. Their turret follows you, and every few seconds they fire a shell that explodes on impact. Bullets barely scratch a tank; explosions and tank shells hurt it.
  - **Withdrawal:** when you drop below 5 stars the military pulls back and the soldiers leave.
- **Health:** you take less damage than before.
- **Car owners fight back:** when you pull someone out of their car, most run away. About a third get angry, shout and run back after you. If you are still standing or driving slowly when they reach the car, they drag you out and drive off in it themselves. Speed off quickly and they give up.
- **Motorbike riders fall off:** ram a motorbike hard with a vehicle and the rider is thrown off, just like you are on a bike. A light touch is not enough. The bike stays on the road unlocked. Out of combat, your health slowly recovers on its own up to 60.
- **Bodies:** people now have health. A light hit knocks them down and they get up again; a deadly one leaves them lying there. Bodies disappear after a while, sooner once you are out of sight, so the police can't pile up.

## Story: Isarfieber

A campaign of 23 story missions in five chapters, with characters, German dialogue and short scenes. Phone booths keep giving smaller side missions in between.

- **Chapters:**
  1. Neu in der Stadt
  2. Der Graf
  3. Isarfieber
  4. Die Erbin: Graf's partner Helene Kessler takes over his business and frames Brandl.
  5. Wiesn-Showdown: the finale on the Theresienwiese.
- **Saved games continue:** if you already finished chapter 3, the story carries on with chapter 4. Sepp is waiting in the Glockenbachviertel.

- **The characters:**
  - **Sepp:** landlord of the Grüner Hirsch in the Glockenbachviertel.
  - **Vroni:** his niece and a racing driver (Olympiapark, Odeonsplatz, airport).
  - **Memo:** a mechanic on the Giesinger Berg.
  - **Kommissar Brandl:** a detective at the Chinesischer Turm (in chapter 5 at the Theresienwiese).
  - **Kathi:** a reporter for the Isar-Kurier, at Marienplatz (chapter 5).
  - Together they fight the property shark Konrad Graf, who wants Sepp's pub, and later his partner Helene Kessler.
- **How it works:**
  - **You choose when:** the next story contact is a small orange **★** on the minimap and the big map, with the name above the character. In the mission panel on the right there is a small **★ Story** button. Tap it to switch the route arrow and light beam to the contact on (**★ Navi**), and tap again to switch it off. It is off by default.
  - Walk up (or stop next to them in a car, without wanted stars) and a scene starts: black bars, camera on both of you, the dialogue as text. The dialogue is also read aloud with the iPad's German voice.
  - Tap anywhere or **Weiter ›** to continue. **Überspringen ››** at the top right skips the scene at any time, also during the chapter title. After a failed attempt, going back replays only the last line.
- **After a mission:** the character phones you. A small call box at the top shows the name and the text, and the line is read aloud. The camera stays on you and you keep playing normally. The lines move on by themselves, or tap **›** to speed them up. Then the next contact appears.
- Each chapter starts with a title card, and the last mission ends with a phone epilogue and an end banner.
- **New mission types:**
  - **Schatten:** tail a black limousine for 70 seconds. More than 75 m behind for 8 seconds loses it, closer than 13 m for 3.5 seconds and you are spotted, and touching it blows your cover.
  - **Schrottreif:** destroy an armoured transporter with escorts, which has about three times a normal transporter's armour.
  - **Luftpost:** fly the small plane from the airport through 9 rings in the air over the city. Each ring drops leaflets.
  - **Freibier-Runde / Beweisfotos (several stops):** drive to each stop in turn. For the photos you have to stand still at each address for 3 seconds.
  - **Kronzeuge / Gefangenentransport (pick-up):** pick someone up by car, then bring them to the hideout. Once they are on board the police come after you (2 or 4 stars), and you have to lose them before the drop-off counts.
  - **Variations:** a supercar to bring to Memo's workshop in Haidhausen, a race to the Deutsches Museum, a bomb at the Maximilianeum, a reconnaissance flight over Hallbergmoos, a cash transporter and, in the finale, Kessler's armoured SUV with three escorts.
  - **Destroy missions (Schrottreif, Geldregen, Wiesn-Showdown):** the mission is won the moment the target blows up (or sinks), no matter how: on foot, by car, from the helicopter or with a tank. (Before, the explosion was wrongly counted as a failure, so Geldregen started over and over.)
  - **Tailing:** at the start you get 30 seconds to catch up with the car you have to follow. After that, falling more than 75 m behind for 8 seconds still loses it.
- **Route arrow:** the yellow arrow above you now always points at the target that is shown. Before, it could point at the previous mission's target, for example on the way to the airport. With **★ Navi** on, the route line on the minimap also leads to the next story contact.

## Online activities

These work in the global lobby with other players, and alone (offline or nobody around) against bots, the bank or the clock.

- **Starting:** walk onto the casino's red carpet or the bank's steps, or drive onto a race's chequered start ring (it has two flags and a sign). The menu opens by itself. If you close it, the button at the bottom opens it again.
- **Playing alone:** if nobody else is in the lobby, a race starts straight away as a time trial. When other players are online, the race menu offers both: invite them or drive a time trial alone. In the casino, bots take the free poker seats and blackjack is against the bank, so both work alone too.

- **Street races (chequered flag on the map):** there are three routes:
  - Altstadtring-Rallye
  - Leopold-Sprint from the Siegestor to the Allianz Arena
  - Flughafen-Run from Hallbergmoos across the apron and down the runway

  Drive onto the start ring with a car or motorbike (not an aircraft) and pick an entry fee. When you race against others, everyone in the lobby gets an invitation and has 30 seconds to drive to the start and join. The winner takes the pot; with 3 or more drivers it is split 65 / 25 / 10 %. Alone it is a time trial for gold, silver or bronze.
- **Bank heist (vault symbol, the Isarbank in the Altstadt):** up to 4 players.
  1. **Hack:** knock out three security systems around the bank, each with its own puzzle:
     - **Connecting wires (harder):** 6 wires (7 with 3 or more players) and 24 seconds. Each socket shows a colour **word** printed in a different ink colour. The word counts, not the ink. The first wrong contact costs 4 seconds, the second sets off the alarm.
     - **Matching a radio frequency:** unchanged.
     - **Cracking the vault code (like Wordle):** a 5-digit code with no repeated digit, 7 tries and 100 seconds. Type 5 digits and tap **OK**. Each digit lights up in place: **green** means right digit in the right place, **yellow** means the digit is in the code but somewhere else, **grey** means it is not in the code. The keypad keeps these colours, so you can see which digits are left. Tap ⌫ to delete a digit.
       - **Only one chance:** if all 7 tries are used up (or the time runs out), the alarm goes off straight away at 100 % and the lock is broken open by force (✖). The heist goes on, but with 3 stars and a smaller share. Leaving the terminal and coming back keeps the same code, your tries so far and the time left, so you can't get a fresh code by cancelling. The whole crew gets the same code.

     Failing the wires or the frequency raises the alarm by about a third. Three failures set it off.
  2. **Drill:** drill the vault while the police arrive. At least one crew member must stay at the entrance.
  3. **Escape:** grab your share and bring it to the hideout, or lose the police.
- **Casino (spade symbol, the Spielbank on Leopoldstraße):**
  - Blackjack against the bank, up to 4 players at one table.
  - Texas Hold'em against other players. Empty seats are filled with bots. Your buy-in comes back as money when you stand up.
  - Open tables from other players appear in the casino's list. Tap **Hinsetzen**, and for poker choose your buy-in on the next page.
  - **Joining is reliable:** your device keeps asking the host for a seat until it appears at the table, for up to 12 seconds; if the host never answers, your buy-in is refunded. The host also resends the table state every 2.5 seconds, so a lost message no longer drops anyone.
  - **Fair odds:** cards are shuffled at random and bots only see their own cards. Blackjack uses six decks, the dealer stands on 17, blackjack pays 3:2 and you can double; there is no splitting. With good play you lose about 1 % of your bets over time, a little more than in a real casino because splitting is missing. Losing streaks are normal variance. The poker bots play reasonably: they judge their hand by simulating the rest of the board, and bluff now and then.
- **Lobby messages:** "Online – globale Lobby" appears once at the start, and "Wieder online" only after more than 10 seconds offline. Each player is announced once when they join. If their connection drops and they come back within 90 seconds, you see "hat die Lobby verlassen" and "ist wieder da" at most once, not a new message every time.
- **Things to know:** whoever opens a table, race or heist is its host. If the host leaves, the table closes and everyone gets their chips back. The lobby messages are public, so in theory someone could read the poker hole cards.

## New places

- **Siegestor:** it now stands free in a roundabout.
- **Olympiastadion:** a bowl of stepped stands with the Marathon gates at both ends. The covered north stand sits under the translucent tent roof on its cable net, held by tall masts outside. The low south side is set into a grass embankment. Inside is a red tartan track with lanes, a mown pitch with its lines and goals, floodlights under the roof edge, two video boards and the Olympic flame bowl.
- **Airport landside, tidied up:** the hotel and the parking garage at the terminals no longer reach onto the pavement and the road. The taxiway lines no longer run across the street.
- **Stunt ramps:** no tree, lamp or bin stands in the run-up or the landing of a ramp any more.
- **University:** the Ludwig-Maximilians-Universität with Geschwister-Scholl-Platz and its fountains lies between the Siegestor and Odeonsplatz.
- **Theresienwiese:** the Bavaria and the Ruhmeshalle stand clear of the road. The beer tents are rebuilt with towers, signs and beer gardens, and there is a new Ferris wheel that lights up at night.
- **Flughafen München:** the airport lies well east of the city, about 350 m further out than before. It has two runways, both terminals, a satellite, the tower, the Munich Airport Center, hangars and parked aircraft. Planes take off and land on the same schedule for every player, so watch out on the runway. Departing planes turn north before they reach the city, and arrivals come in from the east, so no plane flies through buildings. Drive there via the Erdinger Landstraße and the small suburb Hallbergmoos.
- **Airport fence:** a fence runs around the whole airside area (runways, taxiways, apron). The only way in by car is the guarded gate on the Terminalstraße next to Terminal 2, and the barrier only lifts when you drive up to it. Pedestrians stay out of the airside area.
  - **Collision heights:** terminals, satellite, parking garage, hotel, hangars and tower now block aircraft exactly at their drawn size and height. Parked airliners only block along their fuselage, wings and tail, not in a big circle around them.
  - **Police at the airport:** if you hide airside, patrol cars drive to the gate, the barrier opens for them, and on the apron they drive straight to where you were last seen. Without seeing you, they search the airfield and send officers out on foot there too.
- **Hangar (for sale, $40,000):** the second hangar north of the runways can be bought at its door, which is marked like the other homes.
  - **What you get:** inside the hangar stands your own **Privatjet** (black and gold, faster than the small plane at the airport), and the **Kampfhubschrauber** (armed helicopter) waits on the apron in front of the door.
  - **Open hangar:** the hangar is open at the front. You can walk, drive and taxi in and out, and the roof hides while you are inside so you can see your jet. From above you can land on its roof.
  - **Replacements:** if one is destroyed, or you leave it somewhere, a new one is waiting the next time you come back.
  - **Safe zone:** the hangar door is a safe place like your homes, but you can't live there.
- **Flying:** every aircraft at the airport can be flown:

  | Aircraft | Where |
  |---|---|
  | Kleinflugzeug | By the hangars, north of the runways |
  | Privatjet | Inside your hangar (once you own it) |
  | Kampfjet | In the shelters of the air base (Fliegerhorst) |
  | Turboprop | On the apron next to Terminal 1 |
  | Passagierjet | At the east end of the apron |
  | Passagierjets and Großraumjets | At every gate of the terminals (ten airliners, the big ones as Großraumjet) |
  | Scheduled airliners | Wherever one is rolling on the ground: walk up to it while it taxis or waits and tap Einsteigen to take it over |

  - **Stealing:** an aircraft that isn't yours (a mission plane or your own hangar jet excepted) brings the airport police: one star for taking a parked aircraft, two for taking over an airliner with its passengers on board. The hijacked flight is missing from the schedule until its next turn.
  - **Pushback:** the airliners at the gates stand nose-in at the terminal. Hold the brake to roll back (pushback), then turn and taxi out. A message reminds you when you get in.

  - **Get in:** walk up to the aircraft and tap Einsteigen.
  - **Gas and brake:** use the pedals exactly as in a car. The aircraft speeds up smoothly while you hold gas, keeps its speed when you let go, and slows down with the brake.
  - **Take off:** taxi onto a runway and hold gas. When the aircraft reaches its take-off speed, a message says so. Then **pull the joystick down** to lift off. Every aircraft reaches that speed comfortably before the runway ends.

    | Aircraft | Take-off speed |
    |---|---|
    | Kleinflugzeug | about 86 km/h |
    | Turboprop | about 122 km/h |
    | Passagierjet | about 173 km/h |
    | Privatjet | about 137 km/h |
    | Kampfjet | about 187 km/h |

  - **In the air:** the joystick works like a real control stick (inverted). Push it **down to climb** and **up to descend**, and left or right to turn. There are no extra climb or descend buttons any more. Without any input the aircraft holds its altitude.
  - **Land:** brake or let go of the gas, then push the joystick up. Close to the ground the descent flattens out by itself, and you can land on runways, roads, fields and meadows.
  - **Danger:** too slow means a stall, and buildings, the Olympiaturm and a steep touchdown destroy the aircraft.
  - **Landing on roofs:** a gentle touchdown from above works on roofs too, and the aircraft only explodes if it hits a wall or object from the side.
    - **Braking on a roof:** braking is much stronger there. If you roll slowly to the edge, the parapet stops you; roll off fast and you fall.
    - **Getting out and back in:** getting out on a roof takes you down the stairwell to the street next to the building. Standing at the building, **Einsteigen** takes you back up to the aircraft.
- **Kampfhubschrauber (from your hangar):**
  - **Controls:** the joystick tilts the rotor in the direction you push, and the helicopter accelerates that way. **Steigen** (the gas pedal) climbs and **Sinken** (the brake) descends. Let go of both and it holds its height.
  - **More realistic flying:** it has momentum. It takes a few seconds to build up speed (top speed about 165 km/h) and keeps drifting when you let go of the stick. A stability assist then slowly brakes it, and pushing the stick the other way stops you faster. Leaning hard costs lift, so at full speed you slowly sink unless you climb a little. When moving it turns its nose into the flight direction, and in the hover it turns towards the stick. Close to the ground it cushions the descent, but touching down while still fast damages or wrecks it.
  - **Taking off and landing:** the rotor needs a moment to spin up before take-off. Land by descending gently onto a street, field or any roof. Bumping a wall slowly only bounces you off; hitting it fast or touching down too hard destroys it.
  - **Bord-MG (on-board machine gun):** tap or hold the **MG** button. It has endless ammo, aims itself at police, cars, people and other aircraft, and fires downward ahead of you when there is no target.
    - **Overheating:** firing heats the gun up, shown as **MG-HITZE** under the speed. At 100 % it overheats (**MG ÜBERHITZT**, the button turns red), and you have to wait about 3 seconds until it has cooled down completely. Short bursts let it cool on its own.
  - **Fighting back:** the police can bring it down too. Officers on the ground shoot up at you, and the police helicopter fires at you from 4 stars.
  - **Keyboard:** arrow keys fly, W or R climbs, S or F descends, Space fires.
  - **Keyboard:** R or N = climb, F or Shift = descend. **Controller:** left stick, or RB = climb, B = descend.
  - **Missions and pick-ups ignore aircraft:** phone booths, story and job targets, packages, health and weapon pick-ups, shops, garages and race checkpoints only react on foot or in a car, motorbike or other ground vehicle. Flying over them does nothing.
  - **Online:** other players see your aircraft at its real height.
- **Autobahn (A99 and A92):** a motorway runs around the east and south of the city: it comes from the north past Bogenhausen, passes **under the Erdinger Landstraße on a bridge** (the Landstraße rises on ramps onto the bridge deck; cars up there and cars on the Autobahn below don't touch each other; on the ramps, like on the Monopteros hill, cars tilt with the slope), has an interchange with slip roads up to the Landstraße right after it, runs south, then west along the southern edge to the Westend. At the Autobahndreieck east of Giesing the **A92** branches off with two curved slip roads towards Garching and the air base, and ends at a **T-junction with traffic lights** on the Fliegerhorststraße. In the south-east the Autobahn bends round in one smooth, wide curve.
  - **Exits like in real life (interchanges with a bridge):** at Bogenhausen, Haidhausen, Giesing, Sendling and the Westend the town road now crosses the Autobahn on a bridge. On **each** side two one-way slip roads run alongside the Autobahn: they meet the bridge road at a right-angled junction and merge in (or leave it) at a long, shallow angle. Each direction has its own slip roads on its own side, so you never cross the other carriageway: you leave before the junction and join after it, as with right-hand traffic. Coming from town and heading the other way, you simply drive over the bridge and take the slip road on the far side. No zebra crossings or traffic lights out there.
  - **Bridges over the Autobahn:** a concrete deck with a raised edge and steel railings, a pier with three round columns on the central reserve, concrete abutments with stone paving in front of them, and grassed embankments on the approach ramps.
  - **Under the bridges:** the bridge road is no longer painted on the ground below it (that looked like a road crossing the Autobahn). The lane markings, guard rails and the concrete wall in the middle run on under the bridge without a gap.
  - Two lanes in each direction and a bridge over the Isar. The **guard rails and the concrete barrier in the middle are solid**: you crash into them instead of driving through. They only have gaps where a slip road joins.
  - No pedestrians and no traffic lights, and the traffic there drives about twice as fast as in town. It is the quickest way around Munich.
  - **Autobahn traffic drives sensibly:** cars keep to their carriageway and their lane, mostly drive in the right lane (the left one is for faster cars), only take an exit from the right lane, never turn or U-turn across the middle, and brake in good time before the bends and the end of the A92. Where the Autobahn runs off the edge of the map, cars simply drive on out of it. Cars joining from a slip road wait for a gap.
- **Traffic that doesn't crash into itself:**
  - **Right of way:** every car looks a few seconds ahead along its route. Where two routes cross or merge, the car that would get there later waits; if both would arrive at the same time, the bigger road goes first, otherwise traffic from the right. A car that has stopped keeps its spot, so nobody drives into its side.
  - **Traffic lights are obeyed:** before, cars creeping up to a red light could slip past the stop line and drive through. Now they stop before the line, and there is a short all-red phase between the directions so the last car through on yellow clears the junction.
  - **Safe distance:** cars keep a gap that grows with speed and brake for slower cars far enough ahead, so there are no more rear-end crashes on the Autobahn.
- **Making way for sirens:** when a police car, ambulance or fire engine with its siren on comes up (police in a chase, or you with the siren switched on), drivers pull over to the right and slow down or stop until it has passed. On the Autobahn they form an emergency corridor (Rettungsgasse): the left lane moves left, the right lane moves right. Pedestrians hurry off the road, step back from the kerb and watch it go by.
- **Railway at the Hauptbahnhof:** four tracks come up out of a tunnel west of the station (the trains dip down into a walled cutting and disappear under the ground there) and run into the now open, glass-roofed station hall (platforms Gleis 1–4, buffer stops at the concourse). White ICEs and red double-deck regional trains arrive, wait about half a minute and leave backwards into the tunnel again, on the same timetable for every player.
  - **Solid trains:** you can't walk, drive or shoot through a train. Standing on the track pushes you aside, and a moving train knocks people over and shoves and damages cars. A train waiting at the platform is just a wall.
- **Monopteros:** the little temple in the Englischer Garten now stands on its grassy hill, a bit further into the park. Stone steps lead up the south side and a path runs around the temple. People, cars and the camera follow the slope.
- **Garching:** a small town south of Hallbergmoos on the Fliegerhorststraße, with detached houses and a church on the square.
- **Forschungszentrum Garching:** the research campus west of Garching (Lichtenbergstraße / Boltzmannstraße). It has the TUM Physik-Department, Chemie and Maschinenwesen, the MPQ (Max-Planck-Institut für Quantenoptik), the Walther-Meißner-Institut, ESO's round headquarters, the Atom-Ei (the old research reactor dome) and FRM II with its chimney. All are labelled.
- **Fliegerhorst Isartal (military air base):** south-east of the city, reached via the Fliegerhorststraße from Hallbergmoos (star symbol on the map). Behind the fence are barracks, a headquarters, watchtowers, three aircraft shelters with a **Kampfjet** each, a tank park with three **Kampfpanzer**, a military truck and its own runway.
  - **Getting in:** the barrier at the gate only opens for the military and the police. Ram it fast with a car to break through, fly in, or sneak in on foot through the **hole in the fence** in the south-west corner.
  - **Guards:** soldiers stand at their posts. If one sees you inside the fence (about 38 m), or as soon as you take a vehicle, the **alarm** goes off: at least 3 stars, the guards open fire, and the police come through the gate to defend the base. While you are inside during the alarm, you can't lose your stars.
  - **Kampfpanzer (tank):** slow but almost bulletproof, it pushes cars out of the way. The **Kanone** button fires a shell (about 2 seconds to reload, shown under the speed). In the follow camera the turret turns where you look (swipe to aim), otherwise it points forward; the aim assist picks targets near that direction, also the helicopter.
  - **Landing the fighter:** hold **Bremse** in the air: the air brakes are strong at high speed, and above landing speed the jet also loses speed by itself without gas. From full speed you are down to landing speed in about 10 seconds. Then descend gently onto the runway; the descent flattens out by itself close to the ground. On the ground the brakes are stronger at higher speed, too.
  - **Zoom in the air:** in any aircraft, put two fingers on the screen outside the joystick and pinch: fingers together zooms out, apart zooms in. By default the camera sits a bit further back behind the fighter than behind the other aircraft.
  - **Kampfjet (fighter jet):** the fastest aircraft (about 900 km/h) with a strong climb. **Kanone** fires the on-board cannon with endless ammo; like the helicopter MG it overheats (**KANONE-HITZE**). Its shells keep the jet's speed, and the aim assist leads moving targets.
  - **Interceptors:** while you fly a stolen fighter, enemy fighter jets come after you (up to two at a time, a new one every 20 seconds or so). They fire cannon bursts and launch missiles ("Rakete im Anflug"). Turn hard to break a missile's lock ("Rakete ausgetrickst!"). Each one you shoot down pays $2,500. When you land, they fly away.
  - **Replacements:** stolen or destroyed vehicles are back in place, and fallen guards back at their posts, after you have left the area.
- **Radio:** in every car, bike and aircraft a station bar appears at the bottom. Swipe it left or right, or tap the arrows, to switch.

  | Station | Music |
  |---|---|
  | Isar FM | House, trance and electro-pop |
  | Lo-Fi Lehel | Lo-fi hip-hop, jazz-hop and ambient |
  | Radio Weißwurst | Polka, Landler (waltz time) and march |
  | Radio aus | Off |

  - **Every song is new:** each one gets its own key, tempo, chord progression, melody and arrangement, with intros, breaks, fills and endings. Each station rotates through its three styles.
  - **Real-sounding instruments:** plucked guitar, zither and double bass, piano, electric piano, supersaw synths, vocal pads, trumpets, tuba, accordion, clarinet, vibraphone and a full drum kit. They play in stereo with reverb and echo, dance tracks pump with the kick, and lo-fi has vinyl crackle and tape wobble.
  - **Song info:** the radio bar shows the style, artist and title. All artists and titles are made up.
  - **Presenter:**
    - The presenter speaks German with the iPad's voice. It now stays in the background: the voice is quieter, the music only dips a little, and the speech sounds more even (normal speed, no pitch shifting). What they say also appears in the radio bar.
    - **Most natural voice:** the game automatically uses the best German voice on the device (premium or enhanced voices first, robotic novelty voices never). On an iPad you can download such a voice under Einstellungen › Bedienungshilfen › Gesprochene Inhalte › Stimmen › Deutsch (for example Anna or Helena, "Premium" or "Erweitert"). The story characters use it too, female or male to match the character.
    - **How often:** the pause menu has a **Moderation** setting: Oft, Selten (default) or Aus. With Selten the presenter only talks after about every second song and keeps it short. Police news about your manhunt always comes through unless you choose Aus.
    - Some iPads ignore the volume the browser asks for. In that case the voice stays at system volume, but it still comes less often and the music no longer drops away under it.
    - When you get in or switch stations, you hear the station name and the current song.
    - Between songs there is sometimes a short segment: the last song, now and then a station slogan, then traffic, weather, the time or local news, and the next song.
    - When you are wanted, the news reports the manhunt and names your vehicle.
    - Songs sometimes get a short intro too.
    - On iPhone and iPad the voice only starts after you have touched the screen once, which happens anyway when you start the game.

  The music is generated live by the game, so there are no recordings or licences. Each station keeps playing in the background, so when you switch back you land in the middle of a song.
  - **Keyboard:** , and . switch stations. **Controller:** d-pad left / right.
- **Online cars:** when another player's car explodes, you now see it, and the wreck stays. Cars that other players get out of stay parked.

## The Tegernsee valley (new region south of Munich)

The map is now twice as long. South of the city lies the Voralpenland, and beyond it the Tegernsee with its four towns and the mountains around it. The valley is laid out after the real one, shrunk to game size.

### Getting there

- **By car:** take the **A8**. It leaves the A99 where the ring turns west, south-east of the city, and runs straight south. Halfway, the **Tank- und Rastanlage Holzkirchen** lies on both sides (blue signs 500 m before), each with its own slip roads:
  - a fuel station under a canopy with pumps, a shop and the price board
  - marked parking with parked cars
  - the Rasthaus with a terrace and picnic tables (you can buy a Brotzeit there)

  You don't have to stop. Before Holzkirchen the Autobahn narrows to one lane each way, then it ends ("Ende der Autobahn") and the B318 takes you down to Gmund at the north end of the lake. From Gmund the roads run round the whole lake.
- **By train:** the Hauptbahnhof now looks like a station from every side. The concourse is open towards the Bahnhofplatz (big HAUPTBAHNHOF lettering). The front buildings on the Arnulfstraße and the Bayerstraße have glazed entrance halls with a canopy, the name and a clock, so you can walk straight through to the platforms. People stand on the raised platforms instead of sinking into them. Walk to the blue **BOB · Fahrkarten** counter just inside the concourse and buy a ticket to Gmund or Tegernsee. The Bayerische Oberlandbahn comes out of the Taubenberg tunnel, stops in Gmund and ends at Tegernsee station. To get back, buy a ticket at either station. During the ride the camera follows the train from above and behind, and **Vorspulen ⏩** skips to the stop. The line runs through proper cuttings, so the train no longer passes through hills.
- **By plane:** the grass airstrip **Flugplatz Gmund** lies north of the railway, east of the B318. It is mown grass with white markers and a windsock, and runs east–west. A small plane is parked at its hangar, and you can land there with anything that lands on grass.
- **On foot:** walk if you like. It is about 2 km from the edge of the city.

### What is there

- **Gmund:** where the Mangfall flows out of the lake. It has St. Ägidius with its onion dome, the station and the Fischerei.
- **Tegernsee:** Schloss Tegernsee, the former abbey on the shore, with St. Quirin's two towers facing the lake. The Herzogliches Bräustüberl is in the north wing, with its beer garden under chestnut trees. Also here: the Hauptstraße, the Seepromenade, the station (the end of the line), the boat hire and Jagd & Fischerei Huber.
- **Bad Wiessee:** on the west shore, with the Spielbank on the water, hotels and the Adrian-Stoop-Straße.
- **Rottach-Egern:** at the south end, with St. Laurentius and its pointed spire by the water, the Seehotel Überfahrt, the boat hire and the **Wallbergbahn**. The gondolas run up to the top station on the Wallberg.
- **Kreuth:** up the Weissach valley, with St. Leonhard and the Wildbret buyer.
- **Houses:** no more identical blocks. The houses are Upper Bavarian:
  - plastered ground floors and timber upper floors
  - painted window surrounds and green shutters
  - geraniums in the flower boxes
  - wooden balconies
  - shallow roofs with deep eaves
  They stand along the streets with front gardens, some with their gable to the street, some side-on. There are hotels and villas on the shore, wooden boathouses at the water's edge, farmhouses with their barns on the open roads, and a Maibaum in every village.
- **Landscape:**
  - **Mountains:** they rise all round the lake, Hirschberg, Wallberg, Riederstein and Neureuth among them. Their slopes are forested with spruce and beech, with alpine pasture higher up, rock where it is steep and snow on the highest tops. Beyond the map edge more mountains fade into the haze.
  - **Slopes:** you can walk and drive on almost every slope; only real cliffs are solid. Driving follows simple physics:
    - Downhill the car rolls faster, uphill it slows down, and on a very steep climb the wheels spin and you slide back.
    - Across a slope the car drifts downhill.
    - Where the ground drops away faster than the car can follow (a crest, a steep edge), it takes off, falls and lands further down. Landing on a downhill slope is soft; a hard landing on flat ground damages the car.
    - On a gentle slope a stopped car stays put.
    - Driving straight down a mountain is now smooth. The car used to bounce down in little steps for two reasons. After every landing it started again as if the ground were level, so it took off again at once. And the ground under the wheels was calculated slightly differently from the ground that is drawn (up to 30 cm apart). The car now carries the slope's speed through each landing and stands exactly on the drawn ground. It only leaves the ground where the slope really drops away. The car tilts with the ground: nose down going downhill, nose up going uphill, and leaning sideways across a slope. In the air the nose follows the flight path, without snapping. (Version 48 had a slip that stopped cars from turning and tilting on screen. It is fixed in 49.)
  - **Edge of the city:** the hills now fade out smoothly towards Munich, so there is no step in the ground where the city ends.
  - **Countryside:** meadows, woods, cows on the pastures round the farms, and the Isar coming down from the south-west.
- **Swimming:** you can walk into the lake (or the Isar) and swim. Near the shore you wade knee-deep. In deeper water you swim breaststroke with your head above the water: the arms stretch forward, sweep out and pull back, and the legs do a frog kick. When you stop, you tread water upright. Swimming is slower than walking (sprint swims a bit faster). You cannot shoot, fish or use the scope while swimming. Climb out anywhere on the shore, a beach or a pier.
- **On the lake:** sailing boats are out, and the passenger ship runs a round trip between the landing stages: Gmund, Tegernsee, Rottach-Egern, Abwinkl and Bad Wiessee.

### Boats

- **Buying:** buy a boat at the **Bootsverleih** in Tegernsee or Rottach-Egern:

  | Boat | Price |
  |---|---|
  | Ruderboot | $350 |
  | Elektroboot with sun roof | $2,400 |
  | Mahagoni-Motorboot | $16,000 |

- **Mooring:** your boats wait at the nearest landing stage. "Boot an diesen Steg holen" brings them to the stage at that shop.
- **Piers (Stege):** you now walk on top of the planks instead of through them, including the wide landing at the end, which used to be water underneath. Your own boats moor a little further along the pier, clear of the landing.
- **Getting in and out:** walk onto the pier and tap Einsteigen (you can also swim up to a boat and get in). When you get out, you step onto a pier or the shore if one is next to the boat; out on the open lake you jump into the water and swim.
- **Going under:** if a car drives into the lake or the Isar, or an aircraft comes down in the water, you are no longer "wasted": you get out of the wreck and swim to the shore.
- **Driving:** gas, brake and steering work like a car. Boats drift through the turns, bob on the waves, heel into the turn and leave a wake. They bump off shores, piers and boathouses. You can also take a sailing boat or the passenger ship.

### Fishing

- **Gear:** buy the **Angelrute** (with 10 baits) and more **Köder** at Jagd & Fischerei Huber.
- **Where to fish:** stand on a pier or the shore, or sit in a boat that is not moving, then tap **Angeln** and **Auswerfen**.
- **Catching a fish:**
  1. When the float dips, tap **Anschlagen!** in time.
  2. Hold **Einholen** to reel the fish in. Keep the line tight but not too tight: if it is too tight, the line breaks; if it is too slack for too long, the fish gets away.
- **What you can catch:**
  - **Fish species:**
    - The lake: Renke, Seesaibling, Seeforelle, Hecht, Flussbarsch, Brachse, Aal and Waller.
    - The rivers: Bachforelle, Äsche and Huchen.
  - **What decides it:** depth, lake or river, and time of day (eels and catfish bite at night).
- **Selling:** your cool box holds 20 fish. Sell them at the **Fischerei** in Gmund, which also keeps your Fangbuch with your best catches.

### Hunting

- **Licence and rifle:** at Jagd & Fischerei Huber, buy the **Jagdschein** first, then the **Jagdgewehr mit Zielfernrohr** (20 rounds included) and more rounds. The Jagdgewehr is a normal weapon: switch to it and away from it with the Waffe button. Only while you hold it does the **Zielfernrohr** button appear. Shots from the hip hit game too.
- **Game:**
  - **Species:** Reh, Rothirsch, Wildschwein, Gams, Fuchs and Feldhase.
  - **Where they live:**
    - Roe deer and foxes at the edges of the woods
    - Red deer and boar in the forest
    - Hares on the open meadows
    - Chamois high up on the rocky slopes
  - **Looks:** every animal has a smoothly shaped body, neck and head (paler underneath), legs with knees and hocks that bend as they walk and run, and its own markings: the roe deer's white rump patch and chin, the red deer's darker mane, pale rump and branched antlers, the chamois' white face with black stripes and hooked horns, the boar's bristly ridge, snout and tusks, the fox's bushy white-tipped tail and black legs, the hare's long black-tipped ears, and the cows' white Fleckvieh heads, patches and udders.
  - **Behaviour:** they graze (lowering the head right down to the grass) and wander. They notice you sooner when you run or drive, and they bolt at a shot. A boar may turn on you.
- **The scope:** tap **Zielfernrohr** to look through the scope:
  - Drag anywhere to aim.
  - **+/−** zooms (4×, 6×, 12×). The range to what you aim at is shown in the corner.
  - Your breath moves the crosshair. Hold **Atem anhalten** to steady it for a few seconds.
  - **Schuss** fires; **✕** puts the rifle down.
- **Hits and selling:** a shot in the chest or head drops the animal; elsewhere it flees wounded. Walk up and tap **Wild bergen**, then sell the game (and fox pelts) at **Wildbret Kreuth**. Red deer and chamois bring extra for the trophy.
- **The law:** shooting game without a Jagdschein is poaching, and shooting a cow is never a good idea: both bring the police.

### Other details

- **Pedestrians in the villages:** people no longer get stuck or turn around every few steps.
  - The pavements along the winding village roads run diagonally, and people used to bump into the grass beside them again and again. They may now use the grass verge right next to the pavement.
  - When the way ahead ends, they choose the direction with the longest stretch of pavement instead of the first gap.
  - Anyone who ends up inside a tree, a beer-garden table or another obstacle (this also happened on some squares in Munich) simply walks out again.
- **Train ride:** the "Vorspulen" button now disappears as soon as you have used it or got off the train.

- **If you go down in the valley:** being "wasted" or arrested sends you to Tegernsee instead of back to Munich.
- **Saving:** your boats, gear, catch and game are saved with the game (and in your account).
- **Traffic:** the road round the lake has the right of way at every junction, and cars no longer turn into dead-end side streets. There is also much less traffic in the valley than in the city (a few cars instead of a city's worth on the village roads). That ends the traffic jams at Rottach-Egern. At the end of the A8 there was a second jam: cars from both lanes squeezed into one right at the end, and oncoming cars waited for each other. Now the lane ends 130 m earlier and cars move over in good time, sliding across instead of jumping. The B318 also carries on straight out of the Autobahn.

## Online mode: one global lobby

- On the start screen, choose **Online · globale Lobby** and enter a name. Every online player in the world joins the same lobby and sees the others driving and walking around the same Munich.
- The globe icon shows the player list: money, kills and distance. The speech-bubble icon opens the quick chat, which has fixed phrases.
- Shots, grenades, explosions and collisions between players are real.
  - If you take down a player who is wanted by the police, you collect a **bounty** for each wanted star they have.
- **Riding together:** whoever gets into a car first is the driver. Other players walk up to it and tap **Einsteigen** to ride along as passengers.
  - **Seats:** normal cars take 3 passengers; motorbikes and sports cars take 1; the bus takes 14. Aircraft take passengers too: the small plane 3, the turboprop 24, the jet 40.
  - **As a passenger:** you sit inside the vehicle for everyone (on a motorbike you are visible on the pillion seat behind the driver), hear the radio and can shoot out of the window: aim with the joystick and tap Feuer. Your shots never hit your own car. Tap **Aussteigen** to get out, unless the car is going fast.
  - **When the driver gets out:** all passengers get out too. The car stays there unlocked, so one of them can take the wheel straight away.
  - **The driver sees it:** a message in the feed shows when someone gets in or out.
  - **Wanted levels stay personal:** if a passenger is wanted, the police chase the car they are riding in.
- **What every player sees the same:** other players, the cars, planes and motorbikes they drive, their passengers, shots, grenades, explosions (also crashed planes) and cars someone left behind.
- **What is local to each device:** traffic, pedestrians, police, parked cars and missions. Each device runs these itself, so they differ between players. Keeping all of them identical would need one device to simulate the whole city and stream it to everyone else, which public MQTT brokers can't carry smoothly.
- **Smooth movement:** positions are timed with the sender's own clock and blended along a smooth curve using speed and direction, so vehicles you ride in or watch don't stutter when the network jitters. While someone rides along, the driver's device sends updates more often.
- **How it works without a server:** the game connects to three free public MQTT brokers at once over secure WebSockets (EMQX, HiveMQ and the Mosquitto test server). It sends to all three and ignores duplicates, so the lobby keeps working if one of them is down. No account or server setup is needed.
- **Things to know:**
  - These public brokers come with no uptime guarantee.
  - Anyone can read the game messages, which contain only names and positions. Don't use your real name.

## Sound

- **Your vehicle:** cars rumble, motorbikes sound higher and raspier, and the engine starts with a crank when you get in.
- **Aircraft:** each type sounds different.
  - Kleinflugzeug: a buzzing propeller.
  - Kampfhubschrauber: a deep rotor chop and turbine whine.
  - Turboprop: propeller drone with a turbine whine.
  - Passagierjet: rising turbine whine and roar.

  Wind grows with airspeed. You also hear tyre chirps on touchdown and a stall warning when you get too slow. The airport's scheduled planes can be heard from the ground.
- **Traffic:** the three nearest moving cars have their own engine sound, panned left or right. Drivers honk when they are stuck behind you or a pedestrian, and now and then for no reason. Every car has its own horn.
- **Footsteps:** your steps follow your walking rhythm and sound different on pavement, grass and in water, wetter in the rain. You also hear people walking close by.
- **Ambience:** birds by day and crickets at night near parks, and a quiet city hum that grows with the traffic around you.
- **More natural, less tiring sound:**
  - **Gearbox like a real automatic:** gentle driving shifts up early and keeps the revs low. Only full throttle revs the engine out, and flooring it at low revs kicks down a gear. The top gear is an overdrive for relaxed cruising. In gear, the revs follow the speed directly.
  - **Engines:** darker and fuller instead of whiny. The Supersportwagen no longer screams: its V10 now has body from the lower orders and only a little rasp on top. Red lines are realistic, and each engine has a slight pulse once per revolution, as real cylinders never fire perfectly evenly. Idling is quieter.
  - **Sirens:** the German Martinshorn on 440 and 585 Hz, gliding softly between the two tones, through the narrow band of a horn speaker. They are quieter, the farther of two sirens steps back behind the nearer one, and your own siren sounds muffled from inside the car.
  - **Horns:** drivers honk much less often, only after being stuck for a while, and hardly ever for no reason.
  - **No leftover buzz:** after a vehicle exploded (or a passing car went out of earshot) a faint engine buzz and hiss could keep playing. Switched-off engines are now completely silent.
  - **Tyre squeal:** a narrow, slowly wavering band instead of a tone that jumps every frame. Warning and phone beeps are rounder.

## Collisions with buildings

- **Air base gate:** the barrier at the entrance of the Fliegerhorst lifts for you from both sides, driving in and driving out. Inside, the guards still raise the alarm if they spot you. Ramming the barrier still breaks it.
- The collision heights of the city now match what you see, accurate to a few metres. Helicopters, planes, bullets and the police's line of sight all use them.
  - Before, every house within 70 m of a landmark took the landmark's height: houses next to the BMW building counted as 100 m tall, next to the museum 40 m, next to churches 28 m. The edges of every house counted as 28 m, so you could hit an invisible wall high above a low roof.
  - Houses now use their real height: a flat roof with its parapet, or a pitched roof following its slopes and hipped ends.
  - Landmarks (stadium, arena, Hauptbahnhof, Maximilianeum, Deutsches Museum, Frauenkirche, Olympic Tower, Ferris wheel and more) use heights measured from the drawn models, cell by cell (2 m).

## Graphics and performance

- **Roofs in the Tegernsee valley:** looking up from below, you could see through the roof overhangs of the houses (at the eaves and above the gable ends) to the sky. The roofs now have a wooden underside, so they look solid from every angle.
- **Streets up close:** the road edges are sharp now.
  - **Kerbstones:** every street with pavements has a real raised granite kerb along both edges, with a face towards the road and a bevel down to the pavement.
  - **Close-up detail:** the ground gets fine detail that matches the surface: stone grain in the asphalt, joints and slightly different shades on the paving slabs (in the same grid as the pattern further away), and blades of grass with the odd daisy and buttercup on lawns. The detail fades out with distance, so nothing shimmers far away.
- **Grass and meadows:** tufts of grass and wild flowers (white, yellow, purple, pink) grow on lawns, in parks and on the meadows around the camera, not on the fields. They are left out when you look from high up.
  - **Smooth while you move:** each 8 m patch of ground cover is worked out only once and then reused, so driving no longer makes the picture stutter. The kerbstones of a new piece of ground are built one piece per frame, never in the same frame as a ground texture, and the screams are prepared in idle moments instead of all at once after the start.
- **Car lights:** the lights of the limousine, sports car and the other cars sit flush in the body now instead of standing out in front of it.
  - Each light sits on one flat part of the nose or tail.
  - Headlights and tail lights come as clusters with a dark frame and the amber indicator beside the lens.
  - Vans and trucks got flatter lights too.
- **The Isar and its bridges:** the river now runs between stone embankment walls, about 3 m below the streets.
  - The bridges are real stone bridges: arches on piers with pointed cutwaters, stone parapets with a coping and pillars every 8 m. The parapets are solid, so you can no longer drive or walk off the side of a bridge.
  - You can still swim in the Isar. You drop down to the water, and you climb out at the bank.
- **Dead ends:**
  - **Turning circles:** these used to sit in the middle of the through road where a town street meets an Autobahn exit road. They are gone; only the real cul-de-sacs keep one.
  - **Map edge:** streets that run off the edge of the map now carry on out of town. Traffic drives out there instead of turning round.
  - **Cul-de-sacs:** through traffic no longer goes into them, so you no longer see cars making U-turns across the street.
- **Oncoming cars on sharp bends:** they no longer both stop for each other.
- **A99 slip road at the Erdinger Landstraße:** the western one now really joins the road. Before, it stopped a few metres short.

- **No more flickering surfaces (LMU and stations):** where two surfaces lay in exactly the same place, the screen could not decide which one to draw and they flickered.
  - **LMU:** the arched façades now sit clear of the stone base, and the cornice and roof sit on top of the parapet instead of inside it.
  - **Hauptbahnhof:** the platform edge lines, the roof over the entrance halls and the concourse roof no longer share faces with the platforms and front buildings. The HAUPTBAHNHOF lettering on the concourse hangs just in front of the glass.
  - **Gmund and Tegernsee stations:** each platform and its canopy is now one continuous piece instead of many overlapping boxes, with a white edge line along both sides.
- **Lake water:** the fine ripples fade out with distance, so the lake no longer shows a ring-shaped shimmer far out.
- **Street lamps in the valley:** two lamps no longer stand right next to each other.

- **Battery saving:**
  - The game draws at most 60 frames a second. On iPads with a 120 Hz screen it used to draw everything twice as often, which costs a lot of battery for no visible gain in a game like this.
  - The start screen, the pause screen, the big map and the death/busted screens draw 30 frames a second.
  - In the background nothing is drawn and the sound engine is suspended.
- **No more flicker:** the automatic resolution used to switch up and down every 90 frames, and each switch happened right after a frame was drawn, which wiped the picture and briefly showed a white-blue background. Now it only changes rarely (at most every 15 s, and after one step down it never goes back up), and only before a frame is drawn.

- **New graphics engine (three.js r159, previously r128):**
  - **Colour and light:** the picture is now colour-managed (textures in sRGB, light calculated physically in linear space) and goes through filmic tone mapping (ACES) with a light colour grade: a little more saturation and warmth, for a sunny, slightly hazy look in the spirit of GTA San Andreas. Sunlight is warm, shade is lit bluish from the sky with a warm bounce from the ground, and every surface is now lit per pixel instead of per corner.
  - **Sky:** drifting clouds that glow orange in the evening, turn grey and thick in the rain and fade to dark at night.
  - **Times of day:** warm, hazy evening light; at night fewer windows are lit, in warm colours, and floodlit landmarks no longer glare.
  - **Rain:** streets, pavements and squares look wet. They get darker, show puddles and mirror the sky at a glancing angle, while lawns only get a little darker and greyer.
- **Facades with real depth:**
  - Window reveals, frames, sills, lintels, cornices, bricks and the mullions of the windows have normal maps, so they catch the sun and cast fine shading.
  - Window frames and stone surrounds stay white or stone-coloured instead of being tinted with the wall colour. That is the typical Munich look: coloured plaster with white windows.
  - Window panes reflect the sky more at a glancing angle (Fresnel), and they vary from window to window, so not every pane looks the same.
  - Walls get darker towards the ground, as light between houses does.
- **Shop fronts:** 8 kinds of shops (Bäckerei, Café, Apotheke, Mode, Metzgerei, Kiosk, Friseur and garages) with a name board, awnings, a view inside (bread on the counter, shelves, mannequins, magazines) and reflections on the glass. At night the windows are lit warm.
- **Landmarks:**
  - The Frauenkirche now has brick walls with buttresses and tall pointed gothic windows, brick towers and a tiled roof.
  - The Rathaus tower is clad in stone with pointed windows, and its roof is tiled.
- **Roofs, ground and trees:**
  - Roof tiles are modelled with relief.
  - Lawns, parks and fields have large patches of lighter and darker grass, with shade and worn grass under the trees, and the Monopteros hill is grassed like the park around it.
  - Tree crowns are shaded softly and round, darker towards the bottom.
- **New car models:**
  - Cars, taxis, police cars, sports cars, the supercar, SUVs, vans and the ambulance have new bodies: a proper side silhouette with a bonnet, a sloping windscreen, a roofline and a boot, hatchback or fastback.
  - The bodies have rounded edges, real wheel arches, a cabin that narrows towards the roof, corners rounded seen from above, and smooth shading.
  - Windows sit flush with the body and reflect the sky.
  - Details: headlights in their housings, red rear lights, a grille, number plates with the blue EU band, mirrors, door seams and handles, pillars, an exhaust, and roof rails on the SUVs.
  - Police cars get the blue-and-white side stripe. The workshop upgrades (spoilers, body kit, racing stripes, rims, tinted glass) fit the new shapes.
- **Real wheels:** every car's wheels are separate now. Tyres have rounded shoulders, and the rims have five spokes in chrome, black or gold. The wheels turn with the speed (backwards when reversing), and the front wheels steer into the bends. All wheels in view are drawn in only two batches, so the iPad has hardly any extra work.
- **New people:**
  - **Bodies:** people have smooth bodies with a waist, chest and shoulders, tapered arms and legs, knees, hands with thumbs, and real shoes with soles.
  - **Faces:** eyes, eyebrows, a mouth, a jaw and ears.
  - **Clothes:** everyone wears their own outfit: coats down to mid-thigh, jackets with a collar and zip, hoodies with a hood, T-shirts with bare forearms, dresses, Lederhosen with braces and knee socks, and Dirndls with an apron. Some wear tights or shorts.
  - **Hair and accessories:** short hair, a side parting, long hair, a ponytail, a bun, curls or a bald head; beards and glasses; beanies, caps and Trachten hats; scarves, backpacks and handbags.
  - **Same look every time:** everything is chosen from the person's id, so someone always looks the same.
- **People live their lives:**
  - **Everyday activities:** now and then someone stops for a phone call (phone at the ear), reads their phone while walking a bit slower, stops to look around, looks into a shop window with their hands behind their back, or chats with someone passing by (facing each other, taking turns talking with their hands, nodding while listening). Some sit down on a park bench for a while, some of them with their phone.
  - **Standing still:** people breathe and shift their weight from one leg to the other. Some put their hands in their pockets, others cross their arms.
  - **Kinds of people:** there are joggers in T-shirts and shorts who run instead of walk, and older people who walk slowly, a little bent, with shorter steps. People fleeing run with wider arm movements and lean forward.
  - **Heads that look around:** people look at the person they talk to, at a passing siren, at you when you come close (on foot or by car), back at the danger they flee from, or now and then simply around them. Their body turns smoothly instead of snapping to a new direction.
- **Traffic that feels real:**
  - **Turn signals:** AI drivers indicate in good time before they turn or take an Autobahn exit.
  - **Suspension:** every car body dives forward when braking, squats when accelerating and leans out of bends, softly sprung. Waiting cars shake gently with the idling engine.
  - **Exhaust and spray:** slow and waiting cars breathe a little exhaust vapour in the cold. In the rain, fast cars throw up spray from their wheels.
- **Cloud shadows:** on sunny days soft cloud shadows drift slowly across the city: over streets, lawns, roofs and walls ("Hoch" and "Mittel").
- **Cars built properly, nothing sticks out:**
  - Every part is now placed on the body's actual surface. Headlights, rear lights, number plates, the grille and the bumpers follow the slope of the nose and tail, fit the flat part of the face and no longer poke out at the corners. Bumpers fit the narrower ends of the car.
  - Side stripes, sills and police and ambulance markings hug the body and stop at the wheel arches instead of floating over the wheels. Door seams stop above the arches.
  - Mirrors sit on a short arm at the base of the windscreen. The inner wheel arches no longer show through the bonnet of the sports cars.
  - Spoilers sit on the boot lid, or at the end of the roof on a hatchback.
  - All lamps move with the car: brake and reverse lights, indicators, the night glow, the blue lights, the taxi sign and the bomb are mounted on the sprung body. They dip, squat and lean together with it and sit exactly on the lamps of every car type, including buses and lorries.
  - The tyres of the Supersportwagen and Sportwagen now sit inside the narrow, tapered body instead of poking out of the sides.
- **Heavy vehicles at the same quality:**
  - **Bus:** a rounded body with a large windscreen, a band of side windows with black pillars, three glass doors on the right, the MVG white band, a destination display, a roof air-conditioning unit, a rear engine grille and mirrors on long arms.
  - **Lorries (army truck, beer lorry, fire engine):** a rounded cab on a real chassis frame, with a fuel tank, side guards, mudguards and mud flaps. The army truck has a tarpaulin on hoops, the beer lorry Bavarian blue-and-white diamonds, and the fire engine roller shutters, a white band and a roof ladder. Rear doors have hinges and locking bars.
- **Aircraft, helicopters and the tank rebuilt:**
  - **Airliners, turboprop, private jet:** smooth fuselages with a real nose and an upswept tail, a row of cabin windows, outlined doors, a wrap-around cockpit windscreen, cheat lines in the airline colours and a belly in a second colour. The Jumbo has its hump with an upper-deck window row.
  - Wings have a real airfoil, dihedral, a kink and winglets on the jets, plus flap-track fairings. Engines have an intake lip, fan and spinner and hang on shaped pylons. The turboprop's engines sit under its high wing, and its landing gear retracts into side sponsons.
  - Landing gear has struts, braces, bogies with four wheels on the big jets, wheels with hubs and gear doors.
  - Navigation lights: red on the left wingtip, green on the right, white on the tail, flashing red beacons on the top and belly, and white strobes on the wingtips.
  - **Cessna:** a boxy cabin with a windscreen and side windows, a high wing on struts, fixed gear with wheel fairings and a spinner.
  - **Fighter jet:** a smooth fuselage with side air intakes, a bubble canopy, a thin delta wing, canted twin fins, a nozzle, and missiles under the wings and on the wingtips.
  - **Helicopters:** a smooth cabin that runs into the tail boom, with a curved windscreen, chin and door windows, an engine cowling with exhausts, a tail fin and stabiliser, curved skids and tapered rotor blades. The police helicopter says POLIZEI on the tail boom and has a searchlight. Your armed helicopter has stub wings with rocket and gun pods and a chin gun.
  - **Tank:** a hull with sloped front armour, tracks with treads on seven road wheels, a drive sprocket and idler, segmented side skirts, headlights, exhaust grilles, and a wedge turret with sights, hatches, smoke dischargers, a rear rack and a gun with a thermal sleeve and fume extractor.
  - **Motorbike:** a sport bike with a tubular frame, an engine with cooling fins, a teardrop tank, a fairing with a windscreen, a fork, a swingarm, an exhaust, fenders and a brake disc.
- **Nothing glides through anything:**
  - Cars collide as real rectangles. Before, they were chains of circles, so the corners could sink into each other.
  - Trees, lamp posts and bins hit the car's real outline, corners included.
  - People keep a little personal space and no longer walk through each other. You can push through a crowd, and people make way. People talking keep a natural distance.
  - Someone standing in front of or behind a car is pushed out the shortest way, not always sideways.
- **More realistic sound:**
  - **Engines:**
    - The engine sound comes from a model of the engine. A gearbox turns the speed into revs, and you hear the gear changes, with a short dip on every upshift. The revs and the number of cylinders give the pitch.
    - Each car type has its own engine: a four-cylinder in the Kompakt, a six in the Limousine and the police car, a sporty six in the Sportwagen, a ten-cylinder in the Supersportwagen, diesels with their clatter in the taxi, SUV and van, heavy diesels in buses and lorries, a twin in the motorbike and a tank engine.
    - Pressing the gas makes the engine louder and harsher, and the exhaust hisses.
  - **Traffic:** up to five cars around you have their own engines. They get quieter and duller with distance, are placed left and right, and change pitch as they pass (the Doppler effect).
  - **Sirens:** the German two-tone siren (a' – d''). The two nearest sirens are positional, with the Doppler effect as they pass.
  - **Echo:** the city echoes. Gunshots, explosions, crashes and horns ring off the house fronts.
  - **One-shots:**
    - Gunshots have a sharp crack, a bang and an echo.
    - Explosions rumble and are followed by falling debris.
    - Crashes sound like metal, with the tinkling of glass on hard hits.
    - Horns are two-tone and brassy.
    - Tyres squeal when you skid.
  - **Voices:**
    - **Screams that sound human:** every cry is now made like a real voice. It has a vocal-cord pulse with the small irregularities of a real voice, breath noise, and the rough "crack" of a scream. The mouth shape glides from vowel to vowel ("aaah", "au!", "ooh").
      - Six kinds: panic screams, short yelps, pain cries when someone is hit, a groan afterwards while lying on the ground, a fading last cry, and a startled "hey!".
      - Each kind comes in several variants, for men and women, played at slightly different pitch, so you rarely hear the same one twice in a row.
      - People running in panic only scream now; the computer voice is no longer used for them. Near misses get a "hey!" or a yelp more often than a spoken line.
    - Police on foot shout "Polizei! Stehen bleiben!" or "Hände hoch!".
    - Racing past someone on the pavement gets you a "Pass auf, du Depp!".
    - Spoken lines in the game (like an owner shouting after his stolen car) are now said out loud.
    - The voices use your device's German speech voices, with a different pitch and pace for each person.
  - **Ambience:** where many people stand together (Marienplatz, the Christkindlmarkt) you hear the murmur of voices, and in town the church bells strike the hours.
- **Quality settings:** "Hoch" uses the sharpest facades (512 px) and all relief maps, "Mittel" uses smaller facades but keeps the relief, and "Niedrig" switches the relief and the shadows off for older iPads. The resolution still adapts automatically if the frame rate drops.
- **Smooth while flying:** the ground textures of the city are reused from a fixed pool instead of being created anew as you fly, so memory stays flat and the iPad no longer runs out of it. At height the game draws the whole city from one detailed overview map, so nothing loads in patches and no buildings look see-through.
- **Far view:** fog and view distance grow with altitude. The picture quality stays the same.
- **Walking and running:** people walk with bending knees and elbows, planted feet and a natural arm swing, and their steps match their speed. When running they lean into it from the hips, and their legs swing out in front of the body, not behind it.
- **Shadows:** shadows are drawn every frame and locked to the shadow map's pixel grid, so shadows of fast cars and aircraft follow them smoothly without flickering.

## Controls

- **Looking around:** swiping outside the joystick turns the follow camera left and right, and now also up and down, at the same speed (the look sensitivity setting in the menu applies to both). Swipe down to look up at the mountains and the sky, swipe up to look down from higher. On foot the camera stays where you put it. In a vehicle it swings back behind you once you drive on. The camera never dips into a slope.
- **Joystick:** the ring appears exactly where your finger lands, and that spot is neutral, so touching never jerks the player in any direction. Near the screen edge the ring stays fully on screen. At rest the ring is no longer cut off at the bottom.
- **Updates arrive right away:** the game always fetches the newest files from the server instead of an old copy in the browser cache. When an update is detected, the start screen reloads once by itself. The version number is shown below the start buttons.

| | Touch | Controller | Keyboard |
|---|---|---|---|
| Steer / walk | Joystick (left) | Left stick | WASD / arrow keys |
| Aircraft climb / descend | Joystick down / up | Left stick down / up, RB / B | R or N / F or Shift |
| Gas / brake | Pedals (right). Slide your thumb between them. Hold brake while stopped to reverse. | RT / LT | W / S |
| Fire / horn / siren / water | Fire button / horn button | X | Space |
| Sprint (on foot) | Push the joystick fully | B | Shift |
| Get in or out | Button | A | E |
| Start / end a side job (taxi, ambulance, fire engine, bus, beer truck) | Green button above the driving buttons | Right stick click | J |
| Drift / nitro | Buttons | B / RB | Shift / N |
| Fishing (cast, strike, reel in) | Angeln button, then the big button (hold to reel) | – | Space (hold to reel), Esc to stop |
| Scope (aim, zoom, fire) | Zielfernrohr button: drag to aim, +/−, Schuss | – | Space fires, E zooms, Esc or Q puts it down |
| Switch weapon | Button | Y | Q |
| Camera | Camera icon | LB | C |
| Look around (follow camera) | Swipe anywhere right of the joystick | – | – |
| Map | Tap the minimap | – | K |
| Radio station | Swipe the radio bar | D-pad left / right | , and . |
| Chat | Speech bubble | Select | T, then 1–8 |

**Free look in the follow camera:** swipe anywhere outside the joystick and the buttons (not on the minimap) to turn and tilt the camera, as in GTA San Andreas.
- **On foot:** the camera stays where you turned it, and the joystick then walks in the direction you are looking.
- **In a vehicle:** the camera swings back behind you a moment after you let go, once you are driving.
- **Top-down view:** swiping does nothing.
- **Sensitivity:** the **Umschauen** slider in the pause menu sets how fast the camera turns, from 0.4× to 4×. The default is now 1.8×, almost twice as fast as before. Your choice is saved.

Settings are on the start screen and in the pause menu:

- Camera
- Steering style
- Time of day: day–night cycle, day, evening or night
- Weather: changing, clear or rain
- Graphics quality: high, medium or low
- Button size

## Files

| File | Purpose |
|---|---|
| `index.html` | Page, HUD, menus, touch controls |
| `world.js` | Map generator: the city, roads, Isar, buildings, landmarks, shops; the Tegernsee valley with terrain, lake, towns and railway |
| `sim.js` | Game logic: driving physics, traffic, police, weapons, missions, saving |
| `render.js` | 3D graphics: car and people models, instanced wheels, lighting and tone mapping, facades with relief maps, shop fronts, lit windows, sky and clouds, day and night, rain and wet streets, water, cars |
| `net.js` | Online lobby (MQTT over WebSocket) |
| `radio.js` | Car radio with three generated music stations |
| `activities.js` | Races, bank heist and casino (blackjack, Texas Hold'em), online and offline |
| `story.js` | Story campaign: characters, contact points, dialogue scenes, phone calls, chapter cards |
| `alpen.js` | The Tegernsee valley: boats, fishing, hunting with the scope, the BOB train, the passenger ship, animals |
| `account.js`, `config.js` | Accounts and cloud saves (Firebase), save codes |
| `main.js` | Input (touch, controller, keyboard), sound, HUD, lobby UI |
| `install.js` | Install screen: on phones and tablets the game only runs from the home screen |
| `sw.js`, `manifest.webmanifest`, `icon-*.png`, `apple-touch-icon.png` | Home-screen app and offline cache |
| `three.min.js` | three.js r159 (MIT licence) |
| `*.ttf`, `OFL-*.txt` | Fonts Bungee and Barlow Condensed (SIL Open Font License) |

Without an account, your save game and settings stay in the browser on your device.
