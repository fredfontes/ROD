import { describe, expect, it } from 'vitest'
import { defaultSave, parseSave } from '../src/engine/save'

/** The camera rig is part of the save so it survives the end of a race and a page reload. */
describe('camera mode in the save', () => {
  it('defaults to the chase camera', () => {
    expect(defaultSave().camMode).toBe(0)
    expect(parseSave(null).camMode).toBe(0)
  })

  it('keeps a stored camera and tolerates saves written before it existed', () => {
    const legacy = JSON.stringify({ ...defaultSave(), camMode: undefined })
    expect(parseSave(legacy).camMode).toBe(0)
    expect(parseSave(JSON.stringify({ ...defaultSave(), camMode: 2 })).camMode).toBe(2)
  })

  it('rejects garbage and clamps out-of-range values', () => {
    expect(parseSave(JSON.stringify({ ...defaultSave(), camMode: 'hood' })).camMode).toBe(0)
    expect(parseSave(JSON.stringify({ ...defaultSave(), camMode: -3 })).camMode).toBe(0)
    expect(parseSave(JSON.stringify({ ...defaultSave(), camMode: 9 })).camMode).toBe(2)
  })
})
