import { chromeArgs } from '../engine/src/chrome.js'

const checks = []
function check(name, condition, extra) {
  checks.push({ name, ok: Boolean(condition) })
  if (!condition) throw new Error(name + (extra ? `: ${JSON.stringify(extra)}` : ''))
}

const base = { profileDir: '/tmp/dsh-web-browser-profile', headless: true }

const darwin = chromeArgs({ ...base, platformName: 'darwin' })
check('macOS opt-out of OmniboxEverywhere', darwin.includes('--disable-features=OmniboxEverywhere'))
check('macOS keeps the CDP pipe', darwin.includes('--remote-debugging-pipe'))
check('macOS headless keeps --headless', darwin.includes('--headless'))
check('macOS has no linux shm flag', !darwin.includes('--disable-dev-shm-usage'))
check('one --disable-features at most', darwin.filter((arg) => arg.startsWith('--disable-features=')).length === 1)

const darwinGpu = chromeArgs({ ...base, platformName: 'darwin' })
check('macOS headless defaults to software rendering', darwinGpu.includes('--use-angle=swiftshader') && !darwinGpu.includes('--use-angle=metal'))
check('macOS headless disables the GPU for the software path', darwinGpu.includes('--disable-gpu') && darwinGpu.includes('--disable-gpu-sandbox'))
const darwinMetal = chromeArgs({ ...base, platformName: 'darwin', metal: true })
check('macOS can opt back into Metal', darwinMetal.includes('--use-angle=metal') && !darwinMetal.includes('--use-angle=swiftshader'))
const darwinForcedSoftware = chromeArgs({ ...base, platformName: 'darwin', metal: true, swiftshader: true })
check('the swiftshader override wins over Metal', darwinForcedSoftware.includes('--use-angle=swiftshader') && !darwinForcedSoftware.includes('--use-angle=metal'))

const linux = chromeArgs({ ...base, platformName: 'linux' })
check('linux leaves OmniboxEverywhere alone', !linux.some((arg) => arg.includes('OmniboxEverywhere')))
check('linux keeps --disable-dev-shm-usage', linux.includes('--disable-dev-shm-usage'))

const win = chromeArgs({ ...base, platformName: 'win32' })
check('windows leaves OmniboxEverywhere alone', !win.some((arg) => arg.includes('OmniboxEverywhere')))

const headed = chromeArgs({ ...base, headless: false, offscreen: true, platformName: 'darwin' })
check('headed macOS also opts out', headed.includes('--disable-features=OmniboxEverywhere'))
check('headed keeps the offscreen window position', headed.includes('--window-position=-32000,-32000'))

const withExtra = chromeArgs({ ...base, platformName: 'darwin', extraArgs: ['--lang=en-US'] })
check('extraArgs are appended last', withExtra[withExtra.length - 1] === '--lang=en-US')

console.log(JSON.stringify({ ok: true, checks: checks.length, passed: checks.filter((c) => c.ok).length }))
