// Derived provider rows created by dsh-model-sync (opencode-go-responses /

// opencode-go-openai) must inherit the base provider identity, otherwise the

// bar shows 未适配 for a perfectly valid subscription model.

import { accountForProvider, providerIdentityFor } from '../src/accounting.js'

let pass = 0, fail = 0
function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  if (ok) { pass++; console.log('PASS  ' + label) }
  else { fail++; console.log('FAIL  ' + label + ' → 期望 ' + JSON.stringify(expected) + '，实际 ' + JSON.stringify(actual)) }
}

check('exact opencode-go', accountForProvider('opencode-go'), 'opencode-go')
check('derived responses inherits account', accountForProvider('opencode-go-responses'), 'opencode-go')
check('derived openai inherits account', accountForProvider('opencode-go-openai'), 'opencode-go')
check('derived subscription source', providerIdentityFor('opencode-go-responses')?.subscription, 'opencode-go')
check('derived anthropic suffix', providerIdentityFor('opencode-go-anthropic')?.subscription, 'opencode-go')
check('unknown base stays unknown', providerIdentityFor('nope-responses'), null)
check('unknown suffix stays unknown', providerIdentityFor('opencode-go-mystery'), null)
check('non-string stays unknown', providerIdentityFor(42), null)
check('regional preset not stripped (exact wins)', accountForProvider('xiaomi-token-plan-cn'), 'xiaomi-token-plan')

console.log('\n结果：' + pass + ' PASS / ' + fail + ' FAIL')
if (fail > 0) process.exit(1)
