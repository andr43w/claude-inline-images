# inline-images

In the Claude Code extension for VS Code, an image Claude sends you (a screenshot, a mock-up, a chart) shows up as a link: `Sent screenshot.png`. You have to click it to see anything.

This mod draws the picture right there in the chat, under the link. The link still opens the full-size original.

## Install

At the prompt of a Claude Code session in a terminal:

```
/plugin install inline-images --marketplace andr43w/claude-inline-images
```

Answer `y` to add the marketplace, then press Enter to install for your user. It is active straight away, and in every session after that, VS Code included.

From a shell instead:

```
claude plugin install inline-images --marketplace andr43w/claude-inline-images
```

## How it works

VS Code's chat panel has no picture element for mods, but it does draw SVG. The mod wraps each image in an SVG, as base64, under the row of the `SendUserFile` call that sent it.

An SVG there can be at most 131,072 characters, so an image over about 95 KB is shrunk first, with what your computer already has:

| System | Shrinks large images with |
| --- | --- |
| Windows | Windows PowerShell and .NET's System.Drawing, built in |
| macOS | `sips`, built in |
| Linux | ImageMagick (`magick` or `convert`), if installed |

Small images are drawn as they are on every system. A large image that cannot be shrunk shows a one-line note instead. Shrunk copies are written to your temp folder (`%TEMP%\claude-inline-images` or `/tmp/claude-inline-images`).

It draws only in VS Code. The Claude desktop and mobile apps already show sent images inline, and the terminal has its own way.

PNG, JPEG, GIF and BMP files are drawn. Images sent with `display: 'attach'` are left as links.

## Licence

MIT
