import { describe, expect, it } from 'vitest'
import { shortEmbedUrl } from '../src/shared/urls'

describe('shortEmbedUrl', () => {
  it('loops a Short as its own playlist and plays inline', () => {
    const u = new URL(shortEmbedUrl('https://www.youtube.com/embed/abc123?autoplay=1', 'abc123'))
    expect(u.pathname).toBe('/embed/abc123')
    expect(u.searchParams.get('autoplay')).toBe('1')
    expect(u.searchParams.get('loop')).toBe('1')
    expect(u.searchParams.get('playlist')).toBe('abc123')
    expect(u.searchParams.get('playsinline')).toBe('1')
    expect(u.searchParams.has('controls')).toBe(false)
  })
  it('hides the embed controls when asked', () => {
    expect(new URL(shortEmbedUrl('https://www.youtube.com/embed/x', 'x', { controls: false })).searchParams.get('controls')).toBe('0')
  })
  it('leaves other players and bad links alone', () => {
    expect(shortEmbedUrl('https://clips.twitch.tv/embed?clip=x', 'x')).toBe('https://clips.twitch.tv/embed?clip=x')
    expect(shortEmbedUrl('not a url', 'x')).toBe('not a url')
  })
})
