import type { Register } from 'claude-code'

// The VS Code chat panel draws no picture element, only Svg (at most 131072
// characters of markup), so each image is embedded in an SVG as base64.
// 95,000 bytes is 126,668 base64 characters, leaving room for the wrapper.
const MAX_BYTES = 95000
const IMAGE = /\.(png|jpe?g|gif|bmp)$/i
const WIDTHS = [1400, 1100, 900, 700, 550, 400]
const QUALITIES = [80, 60]

type Picture = { base64: string; mime: string; w: number; h: number }
type Drawable = { file: string; svg: string } | { file: string; error: string }
type Run = (argv: string[]) => Promise<{ exitCode: number; stdout: string; stderr: string }>

const fromBase64 = (s: string): Uint8Array =>
  (Uint8Array as unknown as { fromBase64(s: string): Uint8Array }).fromBase64(s)

/** The format and pixel size, read from the file's own header. */
function sniff(bytes: Uint8Array): { mime: string; w: number; h: number } | undefined {
  const b = (i: number): number => bytes[i] ?? 0
  if (b(0) === 0x89 && b(1) === 0x50 && b(2) === 0x4e && b(3) === 0x47) {
    const w = ((b(16) << 24) | (b(17) << 16) | (b(18) << 8) | b(19)) >>> 0
    const h = ((b(20) << 24) | (b(21) << 16) | (b(22) << 8) | b(23)) >>> 0
    return { mime: 'image/png', w, h }
  }
  if (b(0) === 0x47 && b(1) === 0x49 && b(2) === 0x46) {
    return { mime: 'image/gif', w: b(6) | (b(7) << 8), h: b(8) | (b(9) << 8) }
  }
  if (b(0) === 0x42 && b(1) === 0x4d) {
    const w = b(18) | (b(19) << 8) | (b(20) << 16) | (b(21) << 24)
    const h = b(22) | (b(23) << 8) | (b(24) << 16) | (b(25) << 24)
    return { mime: 'image/bmp', w: Math.abs(w), h: Math.abs(h) }
  }
  if (b(0) === 0xff && b(1) === 0xd8) {
    let i = 2
    while (i + 9 < bytes.length) {
      if (b(i) !== 0xff) { i++; continue }
      const m = b(i + 1)
      if (m === 0xff) { i++; continue }
      if (m === 0x01 || (m >= 0xd0 && m <= 0xd9)) { i += 2; continue }
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { mime: 'image/jpeg', h: (b(i + 5) << 8) | b(i + 6), w: (b(i + 7) << 8) | b(i + 8) }
      }
      i += 2 + ((b(i + 2) << 8) | b(i + 3))
    }
  }
  return undefined
}

/** The file as it is, when it is small enough and a format a browser draws. */
async function asIs(read: (p: string) => Promise<string>, path: string): Promise<Picture | undefined> {
  const base64 = await read(path)
  const got = sniff(fromBase64(base64))
  return got && got.w > 0 && got.h > 0 && got.mime !== 'image/bmp' ? { base64, ...got } : undefined
}

export const register: Register = on => {
  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    // The desktop and mobile apps already draw sent images; the terminal has its own.
    if (e.surface !== 'vscode' || e.props.tool !== 'SendUserFile' || e.props.isRunning || e.props.isErrored) {
      return next(e)
    }
    const input = e.props.input as { files?: string[]; display?: string }
    if (input.display === 'attach') return next(e)
    const files = (input.files || []).filter(f => IMAGE.test(f))
    if (files.length === 0) return next(e)

    const read = async (p: string) => (await $.fs.read(p, { as: 'bytes' })).base64
    const run: Run = argv => $.process.run(argv, { timeoutMs: 60000 })

    /** A copy of `file` under MAX_BYTES, made with what this computer has. */
    async function shrink(file: string, size: number, mtimeMs: number): Promise<Picture> {
      const { sysname } = await $.session.machine()
      const stem = `${file.replace(/[^A-Za-z0-9]+/g, '_').slice(-60)}-${size}-${Math.round(mtimeMs)}`

      if (sysname === 'Windows_NT') {
        const ran = await run(['powershell', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
          '-File', `${$.plugin.root}/hooks/shrink.ps1`, file, String(MAX_BYTES)])
        const got = JSON.parse(ran.stdout.trim().split('\n').pop() || '{}') as { path?: string; error?: string }
        if (!got.path) throw new Error(got.error || ran.stderr.trim() || 'could not shrink it')
        const picture = await asIs(read, got.path)
        if (!picture) throw new Error('could not read the shrunk copy')
        return picture
      }

      // macOS has sips built in; Linux needs ImageMagick.
      const dir = '/tmp/claude-inline-images'
      await run(['mkdir', '-p', dir])
      let tool: ((w: number, q: number, out: string) => string[]) | undefined
      if (sysname === 'Darwin') {
        tool = (w, q, out) => ['sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', String(q), '--resampleWidth', String(w), file, '--out', out]
      } else {
        for (const bin of ['magick', 'convert']) {
          const probe = await run([bin, '-version']).catch(() => undefined)
          if (probe && probe.exitCode === 0 && /ImageMagick/i.test(probe.stdout)) {
            tool = (w, q, out) => [bin, file, '-resize', `${w}x>`, '-quality', String(q), out]
            break
          }
        }
        if (!tool) throw new Error('install ImageMagick to draw large images inline')
      }

      const original = sniff(fromBase64((await $.fs.read(file, { as: 'bytes', offset: 0, length: 65536 })).base64))
      for (const w of WIDTHS) {
        if (original && w > original.w) continue
        for (const q of QUALITIES) {
          const out = `${dir}/${stem}-${w}-q${q}.jpg`
          const made = await run(tool(w, q, out))
          if (made.exitCode !== 0) throw new Error(made.stderr.trim() || 'could not shrink it')
          const stat = await $.fs.stat(out)
          if (stat.size <= MAX_BYTES) {
            const picture = await asIs(read, out)
            if (picture) return picture
          }
        }
      }
      throw new Error('too large to draw inline')
    }

    async function prepare(file: string): Promise<Drawable> {
      try {
        const stat = await $.fs.stat(file)
        const picture = (stat.size <= MAX_BYTES ? await asIs(read, file) : undefined) || (await shrink(file, stat.size, stat.mtimeMs))
        const { w, h, mime, base64 } = picture
        const svg =
          `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
          `<image width="${w}" height="${h}" href="data:${mime};base64,${base64}"/></svg>`
        return { file, svg }
      } catch (err) {
        return { file, error: err instanceof Error ? err.message : String(err) }
      }
    }

    const [row, drawn] = await Promise.all([next(e), Promise.all(files.map(f => cached(f, prepare)))])
    const { Box, Svg, Text } = $.ui.resolve(e)
    const name = (f: string) => f.split(/[\\/]/).pop() || f

    return (
      <Box flexDirection="column">
        {row}
        {drawn.map(d =>
          'svg' in d
            ? <Svg key={d.file} source={d.svg} alt={name(d.file)} />
            : <Text key={d.file} dimColor>{name(d.file)}: not drawn inline ({d.error})</Text>,
        )}
      </Box>
    )
  })
}

// One preparation per file per load, so a redraw costs nothing; a failure is
// tried again on the next draw.
const cache = new Map<string, Promise<Drawable>>()
function cached(file: string, make: (f: string) => Promise<Drawable>): Promise<Drawable> {
  const known = cache.get(file)
  if (known) return known
  const made = make(file).then(d => {
    if ('error' in d) cache.delete(file)
    return d
  })
  cache.set(file, made)
  return made
}
