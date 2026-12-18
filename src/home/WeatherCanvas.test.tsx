import { render } from '@testing-library/react'
import { WeatherCanvas } from './WeatherCanvas'
import { sceneOf } from './weatherScene'

it('親のスタイルが欠けても天気の描画で親の高さを増やさない', () => {
  const context = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
  try {
    const { container } = render(
      <section style={{ position: 'static' }}>
        <WeatherCanvas scene={sceneOf(0, false)} />
      </section>,
    )
    const layers = container.querySelectorAll('canvas')
    expect(layers).toHaveLength(2)
    for (const layer of layers) {
      expect(layer.style.position).toBe('absolute')
      expect(layer.style.pointerEvents).toBe('none')
    }
    expect(context).not.toHaveBeenCalled()
  } finally {
    context.mockRestore()
  }
})
