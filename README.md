# Arrows

A phone web app that watches a dartboard and keeps score by itself. 501, 301 and
101, for one or two players, finishing on a double or on any dart.

## Using it

1. Stand the phone on something solid, with the whole board filling the picture.
   A little to one side works best. It must not move during play.
2. Choose a game and tap **Point at the board**. Play starts once the board is found.
3. Throw. Each dart is scored and spoken as it lands. Take the darts out and the
   next turn starts.

If a dart is misread, tap it to change it. **Undo** and **End turn** are there too.
All video stays on the phone. Short text reports (what the detector found, speed,
errors, darts scored; no pictures or names) go to the Vercel runtime logs.

**Known limits.** One camera cannot see a tip hidden behind another dart, and a
dart within a millimetre or two of a wire can be read as its neighbour. A turn
where all three darts miss the board is recognised by someone walking up to it.

To investigate a misread, record the board with the phone's camera app and open
the video with **Use a recorded video instead**.

## Developing

```sh
npm install
npm run model   # fetches and converts the detector (needs Python 3; several minutes)
npm run dev
npm test        # rules, geometry and dart tracking
```

`npm run e2e` plays full games in a browser, then runs the real detector on a test
video. It needs Playwright, a build, and the video from `e2e/make_video.py`.

| File | Job |
|---|---|
| `src/board.ts`, `src/homography.ts` | Board geometry, and mapping the camera view onto it |
| `src/worker.ts`, `src/detect.ts` | Runs the detector and reads its output |
| `src/calibration.ts`, `src/scene.ts` | Finds the board; notices movement and change |
| `src/tracker.ts` | Decides when a dart has landed and when a turn is over |
| `src/vision.ts` | Joins those together |
| `src/game.ts` | X01 rules |
| `src/main.ts` | Screens |
| `src/log.ts`, `api/log.js` | Text reports to the Vercel logs |

## The detector

Dart and board detection uses the model from
[dart-sense](https://github.com/bnww/dart-sense) by Ben Willshaw, licensed for
personal, non-commercial use only and not for redistribution. It is not in this
repository: each build fetches and converts it. Keep deployments behind a login.
