# Path of Building 2 – Webversion

> Für KI-Modelle und alle, die das Projekt übernehmen: Einstieg in [AGENTS.md](AGENTS.md), neue Versionen in [docs/UPDATING.md](docs/UPDATING.md), Erkenntnisse aus dem Spiel in [docs/GAME-FACTS.md](docs/GAME-FACTS.md) (Englisch).

Eine Weboberfläche für [Path of Building 2](https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2), den Build-Planer für Path of Exile 2, mit eingebautem KI-Assistenten.

Alles in diesem Ordner ist unser eigener Code. Der Rest des Repos (`src/`, `runtime/`, `spec/` …) ist das unveränderte Original und wird nur gelesen. Dadurch lassen sich neue Versionen des Originals ohne Konflikte übernehmen.

## Was es kann

- Builds anlegen, importieren (Link von pobb.in, poe.ninja, Maxroll, poe2db, Build-Code oder XML-Datei) und als Code oder Datei weitergeben. Der Code ist derselbe wie in der Desktop-Version.
- Tree, Skills, Items, Config, Calcs und Notes bearbeiten. Jede Änderung zeigt vorher, was sie an den Werten ändert, und lässt sich rückgängig machen.
- Builds werden automatisch im Browser gespeichert. Der Server hält nur Arbeitskopien.
- KI-Assistent auf zwei Wegen, jeweils mit dem eigenen Zugang des Nutzers (wir stellen keine KI bereit):
  - **API-Schlüssel:** Chat direkt in der App. Unterstützt Anthropic (Claude) und alles mit OpenAI-kompatibler Schnittstelle (OpenAI, xAI/Grok, Gemini, OpenRouter, Mistral, lokale Modelle über Ollama oder LM Studio).
  - **MCP-Konnektor:** Die eigene Chat-App (Claude, ChatGPT oder ein anderes MCP-fähiges Programm) wird über eine persönliche Adresse angebunden. Kein API-Schlüssel nötig.
- Der Assistent sucht auch, was die Schadenszahl nicht zeigt: `find_interactions` liest aus den Spieltexten aller Gems, welche Skills zusammenwirken (einer erzeugt etwas, ein anderer nutzt es), und `rank_conditions` misst jede Bedingung, auf die der Build reagiert. Beides liefert Belege (die Originalsätze bzw. Messwerte), keine eigenen Regeln ([engine/api/interactions.lua](engine/api/interactions.lua)).
- **Combo DPS:** Für manche Skill-Paare rechnen wir aus, was das Original nicht kann: zwei Skills im Wechsel (Lightning Arrow löst Lightning-Rod-Pfeile aus, ein Detonator-Skill zündet Gas-Arrow-Wolken). Einzelwerte kommen unverändert aus der Original-Rechenlogik, das Zusammenspiel simuliert [engine/model/plant_trigger.lua](engine/model/plant_trigger.lua), die Anbindung steht in [engine/api/combos.lua](engine/api/combos.lua). Es ist ein Modell: Jede Zahl ist nach Herkunft gekennzeichnet (Spieldaten, Rechenlogik, Patch Notes), jede Annahme steht dabei, ebenso was herauskommt, wenn sie nicht stimmt. Ein weiteres Paar ist ein weiterer Eintrag in `KINDS`.
- **Army DPS:** Das Original rechnet immer nur einen Minion und kennt das Zusammenspiel der Befehle nicht. [engine/model/army.lua](engine/model/army.lua) rechnet die ganze Armee: alle Minions zusammen, deine Befehle als knappe Zeit mit Abklingzeit und Mana, Gaswolken, die ein gesprengter Minion zündet, Ice Armour mit Shattering Roar, gefallene Minions, Muster, Puppet Master und Archon of Undeath. `army.plan` sucht die beste Aufteilung für den vorhandenen Spirit. Die Einzelwerte liest [engine/api/army.lua](engine/api/army.lua) aus Original-Rechenlogik und Spieldaten; die Werte von Puppet Master, Archon of Undeath und die Manakosten der Befehle stammen von poe2db, weil sie im Original fehlen. Auch hier stehen Herkunft, Annahmen und Gegenrechnungen dabei.
- **Monster als Spectre oder Companion:** Im Reiter Skills lässt sich für das Spectre-Gem das Monster suchen oder nach Schaden im eigenen Build sortieren ([engine/api/minions.lua](engine/api/minions.lua)), der Assistent hat dafür `search_monsters` und `rank_monsters`. Für rund zwei Drittel aller Monsterfähigkeiten hat das Original keine Daten; wie viele das beim jeweiligen Monster sind, steht dabei. [engine/minion_damage.lua](engine/minion_damage.lua) rechnet in der Armee zwei Dinge anders als das Original:
  - Schaden von Spectres und Companions nach der Regel von Patch 1.0. Das Original wendet den Stufenfaktor noch auf alles an und zeigt deshalb für Zauber und Added Damage viel zu viel (bei Gem-Stufe 20 mehr als das Doppelte). Geprüft an allen fünf Zahlen der Patch Notes.
  - Raging Spirits und Ravenous Swarm zählen mit. Raging Spirits gibt es nur, solange man selbst Feuerzauber wirkt: Wie viele es dauerhaft sind, was das an Zeit und Mana kostet und was ohne Zaubern übrig bleibt, steht im Dialog. Minions aus Leichen (Unearth, Raise Zombie) fehlen weiterhin.
  - Supports wirken nur auf Fähigkeiten, zu denen sie passen. Das Original fragt nur, ob das Gem irgendetwas Passendes beschwören könnte, und gibt so „Supported Spells deal more Hit Damage“ auch Angriffen.
- **Attribute und Ausrüstung:** Bringt ein Item Stärke, Geschick oder Intelligenz mit, oder verlangt es mehr davon, passt die Wahl an den Attribut-Passives nicht mehr. Die Reiter Tree und Items zeigen dann, was fehlt oder überflüssig ist, und „Switch“ stellt die Passives um. Der Assistent bekommt dieselben Angaben und kann dasselbe tun (`balance_attributes`).
- **Schritt für Schritt im Spiel:** Unter „Share“ macht „Follow it in the game“ aus jedem Build eine `.build`-Datei für den Build Planner in Path of Exile 2 ([offizielle Beschreibung des Formats](https://www.pathofexile.com/developer/docs/game#buildplanner), Version 1, experimentell). Näheres unten in „Die Datei für den Build Planner im Spiel“.
- **Abschnitte:** Skill-Sets, Item-Sets und Passivbäume lassen sich umschalten, kopieren und benennen ([engine/api/sets.lua](engine/api/sets.lua)). Heißt ein Set nach Leveln, etwa „Level 14-42“ oder „Level 43+“, gilt es in der Datei für das Spiel genau dafür.
- **Item-Filter zum Build:** Unter „Share“ macht „Item filter for this build“ aus jedem Build einen Item-Filter für das Spiel. Näheres unten in „Der Item-Filter“.
- **Nützliche Items im Spiel hervorheben:** Unter „Share“ entstehen kurze Suchtexte für das Suchfeld der Truhe und der Händler, je Levelabschnitt. Näheres unten in „Suchtexte für das Spiel“.
- **Notizen** an Gems, Item-Plätzen und Passives (im Baum mit Umschalt+Klick). Sie stehen im Build an derselben Stelle wie in der Desktop-Version und erscheinen im Spiel am jeweiligen Ort.
- **Minion Elemental Max Hit** steht unter der Army DPS: der Elementartreffer, an dem ein Minion stirbt (gewichtet nach dem Spirit, den die Minion-Arten kosten). Das Modell kennt keine Gegner, die zurückschlagen; ohne diesen Wert bevorzugt jede Optimierung Minions, die sofort sterben. Als Ziel heißt er `ArmyElementalMaximumHitTaken`. Auch die Reihenfolge der Passives im Guide berücksichtigt ihn, ebenso das Mana, das die Armee laufend kostet.
- `ComboDPS`, `ArmyDPS` und `ArmyBestDPS` (Anzahl der Minions an den Spirit angepasst) lassen sich in allen Vergleichen und Ranglisten des Assistenten als Ziel verwenden.
- Der Assistent schlägt standardmäßig nur vor: Jeder Vorschlag wird mit der Rechenlogik durchgerechnet und als Karte mit „Apply“ angezeigt. Mit „May edit the build“ darf er selbst ändern, jeder Schritt bleibt rückgängig machbar.

## Die Regeln sind fest

Der Assistent kann nichts bauen, was es im Spiel nicht geben kann. Die Regeln kommen ausschließlich aus der Original-Rechenlogik und ihren Spieldaten, nicht aus dem Wissen des Modells:

- **Jeder Schritt wird als Ganzes geprüft.** Vor und nach einer Änderung des Assistenten wird der Build gegen die Regeln gehalten ([engine/api/rules.lua](engine/api/rules.lua)). Kommt ein Verstoß hinzu, wird der ganze Schritt verworfen: zu viele Passive-, Aszendenz- oder Waffenset-Punkte, nicht erfüllte Attribut- oder Stufenanforderungen von Gems und Items, zu wenig Spirit oder Mana, zu viele Supports in einer Gruppe, Lineage- und Juwel-Grenzen, Supports ohne Wirkung, unzulässige Gem-Stufen.
- **Magic und Rare Items** entstehen nur aus Basistyp und Modifier-Liste des Spiels ([engine/api/crafting.lua](engine/api/crafting.lua)): höchstens 3 Präfixe und 3 Suffixe (Juwelen 2 und 2, Magic 1 und 1), nur Modifier, die es für diese Basis gibt, je Gruppe nur einer, Stufen begrenzt durch die Gegenstandsstufe. Frei geschriebene Items werden abgelehnt.
- **Unique Items** werden unverändert aus den Spieldaten genommen.
- **Eigene Modifikatoren** (Custom Modifiers) kann der Assistent nicht setzen.

Menschen in der Oberfläche werden wie in der Desktop-Version gewarnt, aber nicht blockiert: Sie können weiterhin Items aus dem Spiel einfügen und eigene Modifikatoren eintragen.

## Die Datei für den Build Planner im Spiel

Das Original exportiert nur den fertigen Build, ohne Level. [engine/api/guide.lua](engine/api/guide.lua) ergänzt, was für ein Nachspielen nötig ist:

- **Reihenfolge der Passives:** Aus dem fertigen Baum wird immer der Zweig genommen, der je Punkt am meisten bringt, gemessen mit der Rechenlogik und den Skills des jeweiligen Abschnitts (Schaden voll, Haltbarkeit halb gewichtet). Nichts wird genommen, was später weg muss. Die Wegsuche steht in [engine/model/steps.lua](engine/model/steps.lua).
- **Level:** Punkte aus Level-ups und Quests nach den Spieldaten des Originals. Aszendenzpunkte ab Gebietslevel 22, 38, 60 und 80, Support-Gems der Stufen 2 bis 5 ab 16, 33, 45 und 55 (beides poe2db).
- **Attribute:** Die kleinen Attribut-Passives sind untereinander austauschbar. Der Guide nimmt sie in der Reihenfolge, in der Gems und Ausrüstung das Attribut brauchen. An jedem steht, wie viel bis dahin insgesamt nötig ist und was man stattdessen wählt, wenn die eigenen Items es schon liefern. Die Rechnung steht in [engine/api/attributes.lua](engine/api/attributes.lua).
- **Notizen:** Schritt, Ziel und gemessener Gewinn am Passive; Level, Anzahl, Monster und Uncut Gem am Skill; die gemessene Reihenfolge der Supports; Ausrüstungsziel am Item-Platz. Eigene Notizen kommen dazu.

Gut zu wissen:

- Das Spiel blendet Passives außerhalb ihres Levelbereichs aus (am 14.12.2026 im Spiel gesehen). Darum steht jedes Passive und jedes Gem einmal in der Datei, mit einem Bereich, statt mehrerer Fassungen nebeneinander.
- Der Weg zum nächsten Ziel ist im Baum immer als Ganzes markiert: Ein Wegstück erscheint, sobald das Ziel davor erreicht ist, das erste ab Level 1. Punkt für Punkt freigeschaltet war im Spiel nichts zu erkennen. Schritt und Level des einzelnen Punkts stehen weiter in der Notiz.
- Version 0.25.0 des Originals hatte im Baum von 1.0 Namen statt IDs, seit 0.26.0 stimmen sie. [engine/passive_ids.lua](engine/passive_ids.lua) bleibt als Rückfall für alte Stände (erzeugt mit `python web/scripts/passive-ids.py`).
- Passives, nach denen keine Mana-Regeneration mehr übrig wäre (Necromantic Conduit ohne Soulless Form), kommen erst, wenn sie tragbar sind. Passives, die einen Skill geben (Loyal Hellhound), zählen mit diesem Skill; kennt die Rechenlogik ihn nicht (Demon Magus), zählen sie pauschal wie zehn Prozent Schaden.
- Supports ohne Stufe gibt es aus keinem Uncut Gem mehr, seit Patch 1.0 zum Beispiel Fire Penetration II. Sie sind gekennzeichnet und erscheinen nicht in den Ranglisten.
- Meta-Gems zeigt der Planer im Spiel noch nicht an.
- Einige Skills (Ravenous Swarm, Convalescence, Blink) belegen ihren Spirit in jedem Waffenset, auch in einem ohne Zepter. Dann geht im Spiel ein zweiter Buff nicht an, obwohl genug Spirit da zu sein scheint (am 15.12.2026 im Spiel bestätigt). Die Notiz an den betroffenen Gems erklärt es, ebenso der Reiter Skills; erkannt wird es am Merkmal `ReserveInAllSets` in den Spieldaten.
- Der Server rechnet auf einer Kopie und merkt sich die letzten 40 Ergebnisse nur im Arbeitsspeicher.

## Der Item-Filter

Der Filter besteht aus zwei Teilen. Im Spiel entscheidet der erste Block, der auf ein Item passt, deshalb steht unser Teil oben:

1. **Was der Build braucht (pink).** [engine/api/filter.lua](engine/api/filter.lua) liest es aus dem Build: Basen je Abschnitt (Item-Sets mit Leveln im Namen), gleichwertige Basen mit denselben Verteidigungswerten, Uniques, Runen, Juwelen, Charms und Lineage-Supports, dazu die Gegenstandsstufe, ab der alle geplanten Modifikatoren möglich sind. [server/src/filter/make.ts](server/src/filter/make.ts) schreibt daraus die Regeln. In Karten zählt vor allem das Tier unidentifizierter Items, auf dem Weg dorthin, ob die Basis noch zum Gebiet passt.
2. **Alles andere:** [NeverSinks Filter](https://github.com/NeverSinkDev/NeverSink-Filter-for-PoE2) (MIT-Lizenz, liegt der Datei bei) in der gewählten Strenge, oder der eigene Filter des Spielers über `Import`. Er kennt die Preise, unser Teil nicht.

Ausrüstung für andere Builds wird bis zu den Karten ausgeblendet: normale und magische Waffen vom ersten Gebiet an, Rüstung und normaler Schmuck, sobald die ersten Plätze gefüllt sind. Seltene Stücke bleiben klein sichtbar, sie bringen Gold und Währung. Auf Wunsch wird alles stattdessen klein oder wie üblich angezeigt. Währung, Uniques, Charms und die ersten Waystones sind vor den Karten nie ausgeblendet, egal wie streng der Grundfilter ist. Diese Regeln stehen bewusst hinter allem, was NeverSink als wertvoll führt.

Gut zu wissen:

- **Aktualität:** NeverSinks Einstufung folgt der Wirtschaft im Spiel. Der Server schaut höchstens alle sechs Stunden nach einer neuen Fassung ([server/src/filter/base.ts](server/src/filter/base.ts)) und nimmt sie nur, wenn sie vollständig ist. Sonst gilt die letzte gute Kopie, zuerst die mitgelieferte in `filters/neversink/`. Abschalten: `POB_FILTER_UPDATES=false`.
- **Namen:** Unbekannte Item-Namen können verhindern, dass das Spiel den Filter lädt. Version 0.25.0 des Originals führte 63 Basen noch unter den Namen von vor Patch 1.0 (seit 0.26.0 behoben), deshalb übersetzt [engine/game_items.lua](engine/game_items.lua) nach interner ID. Neu erzeugen, zusammen mit der Kopie von NeverSinks Filter: `python web/scripts/filter-data.py`.
- **Grenzen:** Bei unidentifizierten Items sieht ein Filter nur Basis, Stufe und Tier, keine Modifikatoren. Uniques liegen unter dem Namen ihrer Basis; mehrere können dieselbe haben.
- **Prüfung:** [server/src/filter/syntax.ts](server/src/filter/syntax.ts) liest jeden fertigen Filter nach der [offiziellen Beschreibung](https://www.pathofexile.com/item-filter/about) und kann ein Item hindurchschicken. Der Selbsttest vergleicht so Tausende Items mit dem reinen Grundfilter: Keines darf verschwinden oder seinen Ton verlieren.


## Suchtexte für das Spiel

Das Suchfeld von Truhe und Händlern hebt Items nach ihrem Text hervor und versteht kurze Muster (höchstens 250 Zeichen, `"a|b"` für eines von beiden, zwei Teile in Anführungszeichen für beides). Offiziell beschrieben ist das nicht; die Regeln stammen aus Spieleranleitungen vom Dezember 2026.

1. **Was nützt:** [engine/api/highlight.lua](engine/api/highlight.lua) misst jeden Modifikator, den die Ausrüstung haben kann, je Abschnitt im Build. Verglichen wird dieselbe Basis ohne Modifikatoren, einmal mit ihm und einmal ohne. Auf fertiger Ausrüstung sähe die vierte Resistenz sonst wertlos aus. Gesucht wird ab dem niedrigsten Wert der drittbesten Stufe, die auf diesem Level vorkommt.
2. **Wie man es sucht:** [server/src/highlight/make.ts](server/src/highlight/make.ts) wählt die Textstücke, die je Buchstabe am meisten sagen. Jedes wird gegen alle Zeilen geprüft, die ein Item im Spiel haben kann; was etwas anderes träfe, fällt weg.

Grenzen: nur für das Spiel auf Englisch, nur identifizierte Items, und nur dort, wo das Spiel ein Suchfeld hat. Der Selbsttest prüft, dass alles Versprochene getroffen wird und nichts anderes. Ob die Texte im Spiel wirklich so wirken, lässt sich nur dort sehen.

## Wie es aufgebaut ist

| Ordner | Inhalt |
|---|---|
| `engine/` | Lua-Brücke. `worker.lua` startet die Original-Rechenlogik ohne Oberfläche und beantwortet Aufrufe als JSON-Zeilen. Die Handler in `engine/api/` rufen nur Original-Funktionen auf und enthalten keine eigene Spiellogik. |
| `server/` | Node/TypeScript. Verwaltet Sitzungen (ein LuaJIT-Prozess pro geöffnetem Build), Rückgängig-Verlauf, Import/Export, den Assistenten (`src/ai/`) und den MCP-Konnektor (`src/ai/mcp.ts`). |
| `app/` | Oberfläche (React, Vite, TypeScript). |
| `tests/` | Testbuilds, Vergleich mit dem Original (`parity/`), Prüfungen für Assistent und Konnektor, Browsertests (`ui/`). |
| `filters/` | Kopie von NeverSinks Item-Filter, Grundlage unserer Filter. |
| `scripts/` | Bereitstellen und automatische Updates. |

Die Einweisung, die jedes angebundene KI-Modell bekommt, steht in [server/src/ai/prompt.ts](server/src/ai/prompt.ts). Sie erklärt dem Modell, was Path of Building ist, was der Nutzer sieht, wie ein Build aufgebaut ist und bedient wird und was Nutzer erwarten. Beim MCP-Konnektor wird derselbe Text als `instructions` und über das Werkzeug `how_to_use` ausgeliefert.

## Betrieb auf dem Docker-Host

Der Dienst läuft als Container `pob2-web` (Port 8092). Auf dem Host liegt alles unter `~/pob2-web/`:

| Pfad | Bedeutung |
|---|---|
| `repo/web/` | Kopie dieses Ordners |
| `upstream/` | Klon des Originals, wird von der Update-Aufgabe gepflegt |
| `state/` | Status und Protokolle der Update-Aufgabe (`update.json`, `update.log`, `selfcheck.json`) |
| `settings.env` | Einstellungen für diesen Host |

**Eigene Änderungen ausrollen** (vom Entwicklungsrechner):

```bash
bash web/scripts/deploy.sh
```

Das kopiert `web/` auf den Host, baut ein neues Image, lässt darin den Selbsttest laufen und schaltet erst danach um.

### Automatische Updates des Originals

Auf dem Host läuft stündlich (Minute 23) `scripts/update.sh` als cron-Aufgabe des Benutzers. Sie

1. fragt das Original-Repo nach der neuesten Version des verfolgten Zweigs,
2. baut daraus ein Kandidaten-Image,
3. führt darin den Selbsttest aus (`server/src/selfcheck.ts`: alle Funktionen mit den Testbuilds, inklusive Speichern und Neuladen mit identischen Zahlen),
4. schaltet nur bei bestandenem Test um und behält das vorherige Image als `pob2-web:previous`.

Schlägt Bau oder Selbsttest fehl, läuft die bisherige Version weiter. Der Grund steht in `state/update.json` und wird auf der Startseite der App unten angezeigt.

Einstellungen in `~/pob2-web/settings.env`:

| Variable | Bedeutung | Standard |
|---|---|---|
| `POB_TRACK` | Zweig des Originals: `master` = veröffentlichte Versionen, `dev` = jede Änderung | `master` |
| `POB_PORT` | Port auf dem Host | `8092` |
| `POB_MAX_WORKERS` | Builds gleichzeitig im Speicher, je etwa 300 MB | `6` |
| `POB_DOMAIN` | Öffentlicher Domainname. Wenn gesetzt, läuft Caddy mit Let's-Encrypt-Zertifikat davor | leer |
| `POB_FILTER_UPDATES` | Nach neuen Fassungen von NeverSinks Item-Filter schauen | `true` |
| `POB_AI_ALLOW_PRIVATE` | Assistent darf Modelle im eigenen Netz ansprechen (Ollama, LM Studio) | `true` |

Aufgabe einrichten oder entfernen: `bash ~/pob2-web/repo/web/scripts/install-update-task.sh` bzw. `--remove`. Von Hand prüfen: `bash ~/pob2-web/repo/web/scripts/update.sh`.

### HTTPS mit Caddy und Let's Encrypt

Nötig, sobald Chat-Dienste aus dem Internet (claude.ai, ChatGPT) den MCP-Konnektor erreichen sollen.

1. Domain auf die öffentliche Adresse des Hosts zeigen lassen.
2. Im Router die Ports 80 und 443 an den Docker-Host weiterleiten.
3. In `~/pob2-web/settings.env` die Zeile `POB_DOMAIN=deine.domain` eintragen.
4. `bash ~/pob2-web/repo/web/scripts/update.sh --force`

Caddy holt und erneuert das Zertifikat selbst ([Caddyfile](Caddyfile), [compose.https.yml](compose.https.yml)).

Sobald die App öffentlich erreichbar ist, kann jeder mit der Adresse Builds anlegen. Persönliche Daten liegen nicht auf dem Server, aber die Rechenleistung ist begrenzt (`POB_MAX_WORKERS`).

## Entwicklung

Gebraucht werden Docker, Python 3 und für die Oberfläche Node 22.

```bash
docker compose -f web/compose.yml -f web/compose.dev.yml up -d --build   # Server auf 8092, liest web/engine von der Platte
cd web/app && npm install && npm run dev                                  # Oberfläche auf http://127.0.0.1:5183
```

Änderungen an der Oberfläche sind sofort zu sehen, an `engine/` nach einem Neustart des Containers, am Server nach erneutem Bauen. Wer lokal kein Docker hat, trägt in `app/.env.local` einen anderen Server ein (`POB_BACKEND=http://...`), sonst gilt `http://127.0.0.1:8092`. Direkte Aufrufe an die Rechenlogik: `python web/scripts/engine.py --help`. Einen Build auf vielen Levels durchmessen: `python web/scripts/walk.py --help`.

`deploy.sh --sync` kopiert nur die Dateien auf den Docker-Host. Von dort baut die stündliche Aktualisierung, sobald eine neue Version des Originals erscheint, also nichts Halbfertiges kopieren.

## Vorschau-Varianten

Die Live-Seite folgt nur veröffentlichten Versionen. Daneben lassen sich zwei Vorschau-Seiten betreiben, die schon mit den Daten von Patch 1.0 rechnen. Beide sind auf der Startseite, in jedem Build und in der Einweisung des Assistenten als Vorschau gekennzeichnet.

| Variante | Port | Grundlage | Was wir daran ändern |
|---|---|---|---|
| `reviewed` | 8093 | unveröffentlichter Entwicklungsstand des Originals, auf einen geprüften Commit festgelegt | [engine/changes/reviewed.lua](engine/changes/reviewed.lua): Wirkungen, die durch umbenannte Werte und neue Formulierungen verloren gingen, und Added Attack Time |
| `notes` | 8094 | veröffentlichte Version 0.25.0 | [engine/changes/notes.lua](engine/changes/notes.lua): Änderungen an vorhandenen Skills und Supports aus den Patch Notes. Neue Gems, Items und Rollen fehlen |

Das Original bleibt auch hier unangetastet: [engine/overlay.lua](engine/overlay.lua) ändert die Daten erst nach dem Laden im Speicher, und nur wenn `POB_VARIANT` gesetzt ist. Jede Änderung prüft vorher, ob sie noch nötig ist. Behebt das Original etwas selbst, entfällt unsere Korrektur und wird als ausgelassen gemeldet.

```bash
bash web/scripts/review-dev.sh            # neuesten Entwicklungsstand prüfen, ändert nichts
bash web/scripts/variants.sh              # beide Varianten bauen, testen, starten
bash web/scripts/variants.sh reviewed     # nur eine
bash web/scripts/variants.sh --stop       # beide wieder entfernen
```

Einen neuen Entwicklungsstand übernehmen: `review-dev.sh` ausführen, Abweichungen und verlorene Wirkungen durchgehen, fehlende Korrekturen in `reviewed.lua` ergänzen, dann den Commit in [variants.json](variants.json) eintragen und `variants.sh reviewed` starten. Automatisch übernommen wird nichts.

Bekannte Lücken von `reviewed`:

- Neue Unique Items fehlen noch im Original.
- Umbral Well (Abyssal Lich) rechnet mit den Boni von vor Patch 1.0. Sie stehen fest im Rechenkern und lassen sich nicht über Daten ändern.
- Viele Passives haben im Rechner keine Wirkung, in der veröffentlichten Version genauso (rund 1.200 von 6.600 Zeilen, meist Bedingungen oder Nutzwert). `review-dev.sh` nennt nur, was gegenüber der veröffentlichten Version verloren ging.
- „Maximum Darkness“ zählt mit Absicht nicht: Seit 1.0 ist Darkness eine eigene Ressource des Shadow, Nightguard die frühere.

[review/builds-1.0.0/](review/builds-1.0.0/) enthält zwei unserer mitgelieferten Builds mit Items nach den Regeln von 1.0, für den Tag, an dem eine veröffentlichte Version diese Daten hat. Der dritte (Grave Commander) braucht keine Änderung.

[review/claims-1.0.0.json](review/claims-1.0.0.json) enthält die Zahlen aus den Patch Notes (Skills und Supports mit Wert, alt, neu und Gem-Stufe, dazu Item-Modifikatoren, Passives und Gem-Qualität), gegen die geprüft wird. `disputed` heißt: Patch Notes und Spieldaten widersprechen sich, und poe2db bestätigt die Spieldaten.

## Prüfungen

| Prüfung | Aufruf | Was sie zeigt |
|---|---|---|
| **Alles auf einmal** | `bash web/scripts/check.sh` | Bau, Modelle, Selbsttest, Vergleich mit dem Original und Konnektor. Braucht nur Docker und Python auf dem eigenen Rechner |
| Selbsttest | `docker run --rm pob2-web:latest node dist/selfcheck.js` | Alle Funktionen arbeiten mit echten Builds; Speichern und Neuladen ändert keine Zahl |
| Vergleich mit dem Original | `bash tests/parity/run.sh <url>` | Die Webversion liefert für die Testbuilds exakt die Zahlen eines reinen Original-Laufs |
| Assistent | `python tests/assistant-check.py <url> <build> [edit]` | Werkzeugschleife, Vorschlag, Anwenden, Rückgängig (gegen `tests/mock-model.mjs`) |
| Combo-Modell | `luajit tests/model/plant_trigger_test.lua engine/model` (im Engine-Image) | Simulation gegen von Hand nachgerechnete Fälle |
| Armee-Modell | `luajit tests/model/army_test.lua engine/model` (im Engine-Image) | Armee, Befehle und Planer gegen von Hand nachgerechnete Fälle |
| Reihenfolge der Passives | `luajit tests/model/steps_test.lua engine/model` (im Engine-Image) | Wegsuche, Level der Punkte und Zusammenfassen der Abschnitte |
| Datenkorrekturen | `luajit tests/model/overlay_test.lua engine` (im Engine-Image) | Änderungen der Vorschau-Varianten greifen genau einmal und nur, wo der alte Wert noch steht |
| MCP-Konnektor | `python tests/mcp-check.py <url> <build>` | Protokoll, Einweisung, Werkzeuge, Vorschlagskarten, Modi |
| Oberfläche | `node tests/ui/look-views.mjs <build>` | Klickt mit einem unsichtbaren Chrome durch alle Ansichten und macht Bildschirmfotos. `look-monster.mjs` wählt ein Monster für ein Spectre-Gem, `look-guide.mjs` schaltet Abschnitte um, prüft Notizen und erzeugt die Datei für das Spiel, `look-highlight.mjs` macht die Suchtexte, `look-attributes.mjs` prüft die Hinweise zu Attributen, `look-filter.mjs` macht Item-Filter und prüft die Auswahl |

## Sicherheit in Kürze

- API-Schlüssel liegen nur im Browser des Nutzers. Der Server reicht sie pro Anfrage an den gewählten Dienst durch und speichert oder protokolliert sie nicht.
- Die Konnektor-Adresse ist ein Geheimnis: Wer sie kennt, kann den gerade geöffneten Build lesen und ändern.
- Importiert werden nur Links der bekannten Build-Seiten. Modell-Adressen im Internet müssen HTTPS verwenden.
