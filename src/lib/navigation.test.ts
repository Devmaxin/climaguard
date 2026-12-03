import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import {
  isNavigationItemActive,
  productNavigation,
  utilityNavigation,
} from './navigation.ts'

const howItWorks = productNavigation[0]
const useCases = productNavigation[1]
const overview = utilityNavigation[0]
const designSystem = utilityNavigation[1]
const receipts = utilityNavigation[2]

describe('navigation active state', () => {
  it('does not mark both homepage hash links current on the bare homepage', () => {
    const location = { pathname: '/', hash: '' }

    assert.equal(isNavigationItemActive(howItWorks, location), false)
    assert.equal(isNavigationItemActive(useCases, location), false)
  })

  it('marks only the matching hash link current', () => {
    assert.equal(
      isNavigationItemActive(howItWorks, { pathname: '/', hash: '#how-it-works' }),
      true,
    )
    assert.equal(
      isNavigationItemActive(useCases, { pathname: '/', hash: '#how-it-works' }),
      false,
    )
    assert.equal(
      isNavigationItemActive(useCases, { pathname: '/', hash: '#use-cases' }),
      true,
    )
    assert.equal(
      isNavigationItemActive(howItWorks, { pathname: '/', hash: '#use-cases' }),
      false,
    )
  })

  it('does not mark homepage hash links current on another route', () => {
    const location = { pathname: '/system', hash: '' }

    assert.equal(isNavigationItemActive(howItWorks, location), false)
    assert.equal(isNavigationItemActive(useCases, location), false)
  })

  it('keeps non-hash utility routes active only on their own path', () => {
    assert.equal(isNavigationItemActive(overview, { pathname: '/', hash: '' }), true)
    assert.equal(isNavigationItemActive(designSystem, { pathname: '/system', hash: '' }), true)
    assert.equal(isNavigationItemActive(receipts, { pathname: '/receipts', hash: '' }), true)
    assert.equal(isNavigationItemActive(designSystem, { pathname: '/receipts', hash: '' }), false)
  })
})
