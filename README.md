# Gardendless Android — CreatorSXY fork

This fork directly connects touch planting to the game APIs and defaults to full resolution on devices with more than 4 GiB RAM.

Save protection updates preserve installed game resources. Before constructing the first WebView after an upgrade, the app makes and verifies a private snapshot of existing WebView data, preferences and databases. An isolated page at the original origin reads the all-player save without running the game. The app requires a JSON export to a location outside its own storage and verifies that document by reading it back before allowing the game to start. Back → Export all players also provides a native export path. The original game's Blob export is bridged to Android's document picker.

This protection starts **after** the signed update is installed. It cannot provide a backup before that first installation or guarantee a particular device's outcome. Do not uninstall the old app or clear its data. Private snapshots remain inside app data and are lost on uninstall; keep the verified JSON somewhere independent, such as Downloads. Private snapshot ZIPs are diagnostic copies, not in-game JSON import files.

The all-player JSON is the complete stored player list. The original game's player import accepts one player object at a time. Open `tools/save-backup.html` in a browser without uploading your save anywhere, select the all-player backup, and download each player's individual JSON for the original player import. The page works offline and preserves unknown player properties. The repaired in-game export button already produces the original single-player format.

APK 0.16.24.20012 passed an API 35 emulator test installing the actual 20004 release, seeding real WebView storage, performing a same-signature update, and verifying the snapshot and externally exported JSON before any game scripts ran. This validates a seeded upgrade scenario, not the contents or backup state of a user's physical device.

- Tap a card to select it, then tap a lawn cell once to plant. Or drag a card to a cell and release to plant.
- Card selection calls the original `UIInGame.tryChangingIndex`. The current finger position is converted through Cocos, the lawn cell/preview updates immediately, and release calls the original `LnC.PlaceUIPlant` once. Planting emits no synthetic DOM mouse presses. Original sun, cooldown, terrain and occupancy rules remain in effect.
- Other menus/tools still use the existing mouse adapter; this is a WebView app with game-level planting adaptation, not an Android-native game engine rebuild.
- Multiple fingers have independent contact IDs, positions, card selections and release/cancel lifetimes. Ending one contact leaves the other contacts active. The game's existing planting preview follows the most recently active planting finger; other held cards retain their own action state.
- Swipe horizontally with two fingers in the world chooser and vertically in the settings list. In Guess the Password, touch the slot to clear, tap with a second finger, then lift both. The original game still protects correctly guessed slots.
- Original shared sun, slot cooldown and terrain rules still apply. Releases in the same browser event recheck current sun and the original slot cooldown, and a cell with an asynchronous placement in progress cannot be committed again. Independent actions do not duplicate resources.
- Pickup hit tests use each finger's own point/path, rather than drawing a fictitious mouse sweep between two fingers. Non-planting controls retain scoped mouse callbacks and forward separately identified native touches to built-in engine UI, suppressing duplicate mouse-to-touch simulation.
- Tap-card then tap-lawn uses the latest tapped selection. Simultaneous different plants require each finger to hold/drag its own card; a new contact cannot be matched to an anatomical finger after lift-off.
- Holding one finger no longer becomes right-click, so holding/dragging a plant does not unexpectedly activate the shovel.
- Back → Performance → Full resolution restores the full WebView viewport. Existing saved profile choices are retained. This removes wrapper downscaling, but cannot add detail missing from the original art or an engine-limited canvas.
- In-app updates point to this fork, not the original Android wrapper.

## Game updates

The build uses the official **0.16.31** desktop release, whose archive hash is pinned in `scripts/game-source.py`. It extracts only the frontend, without running the Windows executable. The compatible browser platform scripts come from a pinned official Docker image. Build provenance records both sources. Manual review is required to change the pinned version or publish an APK.

New installations start with the bundled resources. Existing installations can install a newer bundle after the app verifies its private snapshot and the exported all-player JSON. Choosing Later opens the existing resources. An interrupted resource swap restores the previous directory on the next launch. The WebView's save origin and storage are preserved.

## Build locally

Use an x86-64 Linux machine with Python 3.11+, Docker, JDK 17, and Android SDK 35. Choose an unused destination for extraction.

```sh
python3 scripts/game-source.py > build-source.json
python3 scripts/game-source.py --extract ../pvzge_web/docs
./gradlew assembleDebug
```

## Retained-resource wave compatibility

Save protection intentionally keeps the installed game files, so the app version and actual game version can differ. The Back menu now reports both. Some older game builds count asynchronous wave actions manually: an empty RTID lookup (including pirate1's disabled `//Wave1Event`) leaves its Promise unresolved and keeps the wave damage timer at Infinity after the first zombie. The adapter detects that specific legacy controller factory and uses the upstream Promise.all behavior, including empty-array completion. Existing spawn actions, health thresholds, flag delays and shared game rules are preserved. Modern controllers already using Promise.all are left untouched. No save or installed resource file is rewritten by this fix.

## Input design

This fork reuses Cocos Creator's built-in multi-touch routing for engine UI. Forwarded contacts receive distinct IDs, while duplicate mouse-to-touch simulation is suppressed only during adapter dispatch. Existing mouse-only game callbacks still run in each contact's saved context. No additional gesture-recognition dependency is needed: recognizing pinch/swipe does not separate the game's shared card selection, placement cursor, sun and cooldown state. Planting and pickups continue to use the original game APIs and rules.

## Validation

```sh
node --test tests/*.test.cjs
python3 -m unittest discover -s tests -p 'test_*.py'
```

Tests cover direct planting, identifier reordering, partial release/cancel, three independent card drags, fresh shared resource checks, disposable-card ownership, asynchronous preview races, surviving fallback holds, frame-rate control and resource validation. The release workflow boots the official game with browser touch input and verifies three different plants, independent sun collection during a held plant, no fictitious sweep between fingers, same-event cooldown/sun/occupancy guards, and two built-in engine buttons held/released independently with exactly one click each; screenshots and state are retained. The game still has one primary planting preview and shared resources. Special minigames with their own shared drag object have not been verified as independent multi-pointer controls. These checks do not establish real-device compatibility. Test planting, dragging, shovel, save import/export, pause/resume and image clarity on Samsung Tab S10+ before treating a release as device-verified.

## Upstream

Forked from [MrPurple666/pvzge-android](https://github.com/MrPurple666/pvzge-android), based on Caten Hu's Android port. Game by Gzh0821. Original notices are retained in source files. Android wrapper: GPL-3.0; game code and third-party assets retain their respective rights and licenses.
