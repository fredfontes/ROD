import { describe, expect, it } from 'vitest'
import { defaultSave, parseSave } from '../src/engine/save'
import { selectableCars } from '../src/game/data'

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

  it('rejects Carrasco from an old locked save and accepts it after a championship win', () => {
    const locked = { ...defaultSave(), car: 'carrasco', championsWon: 0 }
    expect(parseSave(JSON.stringify(locked)).car).toBe('sucateiro')
    expect(selectableCars(0).some(car => car.id === 'carrasco')).toBe(false)
    const unlocked = parseSave(JSON.stringify({ ...locked, championsWon: 1 }))
    expect(unlocked.car).toBe('carrasco')
    expect(selectableCars(unlocked.championsWon).some(car => car.id === 'carrasco')).toBe(true)
  })
})

describe('graphics image adjustments', () => {
  it('defaults brightness and contrast to neutral and clamps persisted values', () => {
    expect(defaultSave().brightness).toBe(100)
    expect(defaultSave().contrast).toBe(100)
    const parsed = parseSave(JSON.stringify({ ...defaultSave(), brightness: 200, contrast: 25 }))
    expect(parsed.brightness).toBe(150)
    expect(parsed.contrast).toBe(50)
  })
})
