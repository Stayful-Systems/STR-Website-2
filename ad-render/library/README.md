# Photo library

79 interior photos (`lib01.jpg` to `lib79.jpg`) from the house's own furnished lets, cleared by Zac on 1 Dec 2026 for
lead database customers' ad packs. The kit-design picture ads open on one of them when the customer has not uploaded
photos of their own (the customer's own photo always comes first).

- Each photo is described in `src/lib/ad-packs/photo-library.ts` (room, light or dark, where the words fit, whether a tall
  crop works, and whether it may be used at all). A photo with a TV logo, a face print, a toilet in shot or a duplicate is
  marked unusable and is never picked.
- Names carry no address or town, and no file holds hidden data (EXIF or GPS). `render-assets.test.ts` checks both.
- Only the one chosen photo is copied into a render, never the folder.
