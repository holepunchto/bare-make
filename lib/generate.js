const fs = require('fs')
const os = require('os')
const path = require('path')
const cmake = require('cmake-runtime/spawn')
const toolchains = require('cmake-toolchains')
const ninja = require('ninja-runtime')()
const errors = require('./errors')

try {
  fs.accessSync(ninja, fs.constants.X_OK)
} catch {
  fs.chmodSync(ninja, 0o755)
}

module.exports = async function generate(opts = {}) {
  const {
    preset = null,
    source = '.',
    build = preset ? null : 'build',
    platform = os.platform(),
    arch = os.arch(),
    simulator = false,
    environment = null,
    minimumVersion = null,
    cache = true,
    sanitize = null,
    fuzz = false,
    debug = false,
    withDebugSymbols = false,
    withMinimalSize = false,
    define = [],
    cwd = path.resolve('.'),
    color = false,
    verbose = false,
    stdio
  } = opts

  let target = `${platform}-${arch}`

  if (simulator) target += '-simulator'
  else if (environment) target += `-${environment}`

  if (target in toolchains === false) {
    throw errors.UNKNOWN_TOOLCHAIN(`No toolchain found for target '${target}'`)
  }

  const args = ['-G', 'Ninja', '-S', source]

  if (build) args.push('-B', path.resolve(cwd, build))

  if (preset) args.push('--preset', preset)

  args.push('--toolchain', toolchains[target])

  if (cache === false) args.push('--fresh')

  args.push(
    `-DCMAKE_BUILD_TYPE=${debug ? 'Debug' : withDebugSymbols ? 'RelWithDebInfo' : withMinimalSize ? 'MinSizeRel' : 'Release'}`,

    `-DCMAKE_MESSAGE_LOG_LEVEL=${verbose ? 'VERBOSE' : 'NOTICE'}`,

    `-DCMAKE_MAKE_PROGRAM=${ninja}`,

    // Export compile commands for use by external tools, such as the Clangd
    // language server (https://clangd.llvm.org).
    '-DCMAKE_EXPORT_COMPILE_COMMANDS=ON'
  )

  const compilerFlags = []
  const linkerFlags = []

  if (debug || sanitize || fuzz) {
    compilerFlags.push(platform === 'win32' ? '/Oy-' : '-fno-omit-frame-pointer')
  }

  if (sanitize) {
    compilerFlags.push(`-fsanitize=${sanitize}`)
    linkerFlags.push(`-fsanitize=${sanitize}`)

    // Identical code folding merges globals whose contents, including their
    // redzones, are identical, which AddressSanitizer then reports as ODR
    // violations.
    if (platform === 'win32') linkerFlags.push('/OPT:NOICF')
  }

  if (fuzz) {
    compilerFlags.push('-fsanitize=fuzzer-no-link')

    args.push('-DFUZZ=ON')
  }

  if (color) compilerFlags.push('-fcolor-diagnostics')

  if (minimumVersion !== null) {
    switch (platform) {
      case 'darwin':
      case 'ios':
      case 'watchos':
        args.push(`-DCMAKE_OSX_DEPLOYMENT_TARGET=${minimumVersion}`)
        break
      case 'android':
        args.push(`-DANDROID_PLATFORM=android-${minimumVersion}`)
        break
      default:
        throw errors.UNSUPPORTED_MINIMUM_VERSION(
          `Platform '${platform}' has no minimum version to set`
        )
    }
  }

  let projectInclude = null

  for (const entry of define) {
    const match = entry.match(/^CMAKE_PROJECT_INCLUDE(?::[^=]*)?=(.*)$/)

    if (match) projectInclude = match[1]
    else args.push(`-D${entry}`)
  }

  // A project include of the user's own runs first, as it may change the test
  // launcher.
  args.push(
    `-DCMAKE_PROJECT_INCLUDE=${projectInclude ? projectInclude + ';' : ''}${path.join(__dirname, 'project-include.cmake')}`
  )

  const env = { ...require('#env') }

  if (compilerFlags.length) {
    for (const name of ['CFLAGS', 'CXXFLAGS']) {
      env[name] = append(env[name], compilerFlags)
    }
  }

  if (linkerFlags.length) {
    env.LDFLAGS = append(env.LDFLAGS, linkerFlags)
  }

  const job = cmake({ args, cwd, stdio, env })

  return new Promise((resolve, reject) => {
    job.on('exit', () => {
      if (job.exitCode === 0) {
        resolve()
      } else {
        reject(errors.GENERATE_FAILED('Build system generation failed'))
      }
    })
  })
}

function append(flags, additional) {
  return flags ? `${flags} ${additional.join(' ')}` : additional.join(' ')
}
