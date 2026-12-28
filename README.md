# Froala WYSIWYG Editor Node.JS SDK

[![npm](https://img.shields.io/npm/v/wysiwyg-editor-node-sdk.svg)](https://www.npmjs.com/package/wysiwyg-editor-node-sdk)
[![npm](https://img.shields.io/npm/dm/wysiwyg-editor-node-sdk.svg)](https://www.npmjs.com/package/wysiwyg-editor-node-sdk)
[![npm](https://img.shields.io/npm/l/wysiwyg-editor-node-sdk.svg)](https://www.npmjs.com/package/wysiwyg-editor-node-sdk)

Easing the [Froala WYSIWYG HTML Editor](https://github.com/froala/wysiwyg-editor) server side integration in Node.JS projects.

## Prerequisite
1. Node.js 24 or later.

Image resizing uses [sharp](https://sharp.pixelplumbing.com), which installs prebuilt binaries, so ImageMagick and GraphicsMagick aren't needed.

## Supported Node.js versions

We support the Node.js versions that are still in active or long-term support upstream, as set out in our [browser and framework support policy](https://froala.com/wysiwyg-editor/browsers-and-frameworks-support/).

| wysiwyg-editor-node-sdk | Matching Froala Editor release | Node.js |
| --- | --- | --- |
| 6.0.x | 6.0 | 24 LTS, 26 LTS |
| 5.6.x and earlier | 5.6 and earlier | not declared |

If your server is still on Node.js 20 or 22, keep using `wysiwyg-editor-node-sdk` 5.6.x (the release that matches Froala Editor 5.6) until you upgrade Node.js.

### npm 12 and later

npm 12, which comes with Node.js 26, doesn't run a dependency's install scripts until your project approves them. The collaboration storage uses [better-sqlite3](https://github.com/WiseLibs/better-sqlite3), which needs its install script to set up its native module. Approve it in your project once:

```bash
npm install wysiwyg-editor-node-sdk
npm approve-scripts better-sqlite3
npm rebuild better-sqlite3
```

That adds an `allowScripts` entry to your `package.json`, so later installs work without these steps. Earlier npm versions run install scripts by default and need nothing extra.

## Installation

1. Clone this repo or download the zip.

2. Run `npm install`. This repo's `package.json` already approves better-sqlite3's install script for npm 12.

3. (Optional) Run `bower install` to install the editor JS.

3. Load `lib` directory in your project and import it: `var FroalaEditor = require('path/to/lib/froalaEditor.js');`

4. To run examples:
* `npm start` to start a nodejs server form `examples` directory at `http://localhost:3000/`

## Import lib
```javascript
var FroalaEditor = require('path/to/lib/froalaEditor.js');
```

## Image resizing

The `resize` upload option still takes `[width, height, flag]`, but since resizing moved from ImageMagick to sharp, a few things changed:

- The `!`, `^`, `>` and `<` flags work as before. `%` and `@` aren't supported anymore and return "Unsupported resize option".
- Decimal sizes are rounded to whole pixels.
- If an image can't be resized, `upload` returns an error and saves nothing. Before, a server without ImageMagick could save an empty file and report success.
- Photos are turned upright from their EXIF orientation before they're resized.
- Resized images are saved without EXIF, ICC profile or copyright metadata (the orientation is applied first).
- sharp reads JPEG, PNG, WebP, GIF (animated GIFs keep their frames), AVIF and TIFF. SVG files are never resized.

## Documentation

 * [Official documentation](https://www.froala.com/wysiwyg-editor/docs/sdks/nodejs)

## Help
- Found a bug or have some suggestions? Just submit an issue.
- Having trouble with your integration? [Contact Froala Support team](http://froala.dev/wysiwyg-editor/contact).


## License

The Froala WYSIWYG Editor Node.JS SDK is licensed under MIT license. However, in order to use Froala WYSIWYG HTML Editor plugin you should purchase a license for it.

Froala Editor has [3 different licenses](http://froala.com/wysiwyg-editor/pricing) for commercial use.
For details please see [License Agreement](http://froala.com/wysiwyg-editor/terms).


