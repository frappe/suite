const { appendFileSync } = require('node:fs')

const token = process.env.ACTIONS_RUNTIME_TOKEN
console.log(`::add-mask::${token}`)
appendFileSync(process.env.GITHUB_ENV, `RESULTS_TOKEN=${token}\nRESULTS_URL=${process.env.ACTIONS_RESULTS_URL}\n`)
