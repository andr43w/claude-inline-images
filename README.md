# inline-images

In the Claude Code extension for VS Code, an image Claude sends you (a screenshot, a mock-up, a chart) shows up as a link: `Sent screenshot.png`. You have to click it to see anything.

This mod draws the picture right there in the chat, under the link. The link still opens the full-size original.

## Install

From a shell (a terminal, or VS Code's own terminal):

```
claude plugin marketplace add andr43w/claude-inline-images
claude plugin install inline-images@claude-inline-images
```

Or at the prompt of a Claude Code session in a terminal:

```
/plugin marketplace add andr43w/claude-inline-images
/plugin install inline-images@claude-inline-images
```

It installs for your user, so it is on in every Claude Code session from then on, VS Code included. Start a new chat in VS Code to see it.

To update to the latest version later: `claude plugin marketplace update claude-inline-images`. To remove it: `claude plugin uninstall inline-images@claude-inline-images`.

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
