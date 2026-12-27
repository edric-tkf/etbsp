import type { Song, SongCategory, SongSection, SongSectionType, SongSlide } from '../types/models';

export const MAX_LINES_PER_SONG_SLIDE = 2;

export const DEMO_SONG_AUTHORS = ['demos', 'planetshakers', 'planetboom'] as const;
const DEMO_SONG_AUTHOR_SET = new Set<string>(DEMO_SONG_AUTHORS);

/**
 * Classifies a song into "demos" when its artist/author (or any comma-separated
 * collaborator) is "Demos", "Planetshakers", or "planetboom" (case-insensitive).
 * All other songs belong to "general".
 */
export function getSongCategory(song: Pick<Song, 'artist' | 'author'>): SongCategory {
  const candidates = [song.artist, song.author]
    .filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
    .flatMap((v) => v.split(','))
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean);

  for (const token of candidates) {
    if (DEMO_SONG_AUTHOR_SET.has(token)) {
      return 'demos';
    }
  }
  return 'general';
}

export function partitionSongsByCategory(songs: Song[]): {
  general: Song[];
  demos: Song[];
} {
  const general: Song[] = [];
  const demos: Song[] = [];
  for (const song of sortSongsAlphabetically(songs)) {
    if (getSongCategory(song) === 'demos') {
      demos.push(song);
    } else {
      general.push(song);
    }
  }
  return { general, demos };
}

const BRACKET_HEADING_REGEX = /^\[([^\]]+)\]\s*:?\s*$/;
const SECTION_HEADING_REGEX =
  /^\[?\s*(verse(?:\s+\d+)?|chorus(?:\s+\d+)?|pre[\s-]?chorus(?:\s+\d+)?|bridge(?:\s+\d+)?|intro(?:\s+\d+)?|outro(?:\s+\d+)?|tag(?:\s+\d+)?|ending(?:\s+\d+)?|refrain(?:\s+\d+)?|interlude(?:\s+\d+)?|vamp(?:\s+\d+)?|instrumental(?:\s+\d+)?|v\d+|c\d+|b\d+)\s*(?:\]|:)?\s*$/i;

export function inferSectionType(heading: string): SongSectionType {
  const lower = heading.toLowerCase().trim();
  if (lower.startsWith('pre-chorus') || lower.startsWith('pre chorus') || lower.startsWith('prechorus')) {
    return 'pre-chorus';
  }
  if (lower.startsWith('chorus') || lower.startsWith('refrain') || /^c\d+$/i.test(lower)) return 'chorus';
  if (lower.startsWith('bridge') || /^b\d+$/i.test(lower)) return 'bridge';
  if (lower.startsWith('intro')) return 'intro';
  if (lower.startsWith('outro')) return 'outro';
  if (lower.startsWith('tag')) return 'tag';
  if (lower.startsWith('ending')) return 'ending';
  if (lower.startsWith('verse') || /^v\d+$/i.test(lower)) return 'verse';
  return 'other';
}

function normalizeSectionHeading(raw: string): string {
  const cleaned = raw.replace(/^\[|\]$/g, '').replace(/:$/, '').trim();
  const lower = cleaned.toLowerCase();
  if (/^v(\d+)$/.test(lower)) return `Verse ${lower.slice(1)}`;
  if (/^c(\d+)$/.test(lower)) return `Chorus ${lower.slice(1)}`;
  if (/^b(\d+)$/.test(lower)) return `Bridge ${lower.slice(1)}`;
  return cleaned.replace(/\b\w/g, (m) => m.toUpperCase());
}

function isSectionHeading(line: string): boolean {
  return BRACKET_HEADING_REGEX.test(line) || SECTION_HEADING_REGEX.test(line);
}

/**
 * Splits lyric lines into slides of up to TWO lines per slide,
 * starting a fresh slide whenever an intentional blank line ("") appears.
 */
export function groupLinesIntoTwoLineSlides(
  lines: string[],
  section: { id: string; title: string; type: SongSectionType; timestamps?: Array<number | undefined> },
  songId: string
): Omit<SongSlide, 'slideIndex' | 'totalSlides'>[] {
  const groups: Array<Array<{ text: string; origIdx: number }>> = [];
  let currentGroup: Array<{ text: string; origIdx: number }> = [];

  lines.forEach((line, idx) => {
    const trimmed = line.trim();
    if (trimmed.length === 0) {
      if (currentGroup.length > 0) {
        groups.push(currentGroup);
        currentGroup = [];
      }
      return;
    }
    currentGroup.push({ text: trimmed, origIdx: idx });
  });

  if (currentGroup.length > 0) {
    groups.push(currentGroup);
  }

  const slides: Omit<SongSlide, 'slideIndex' | 'totalSlides'>[] = [];
  let slideCounter = 0;

  for (const group of groups) {
    for (let i = 0; i < group.length; i += MAX_LINES_PER_SONG_SLIDE) {
      const pair = group.slice(i, i + MAX_LINES_PER_SONG_SLIDE);
      const firstOrigIdx = pair[0].origIdx;
      const ts = section.timestamps?.[firstOrigIdx];
      slides.push({
        id: `${songId}-${section.id}-${slideCounter}`,
        songId,
        sectionId: section.id,
        sectionTitle: section.title,
        sectionType: section.type,
        lines: pair.map((item) => item.text),
        timestamp: ts,
      });
      slideCounter += 1;
    }
  }

  return slides;
}

export function computeSongSlides(song: Song): SongSlide[] {
  const rawSlides: Omit<SongSlide, 'slideIndex' | 'totalSlides'>[] = [];
  for (const section of song.sections) {
    rawSlides.push(...groupLinesIntoTwoLineSlides(section.lyrics, section, song.id));
  }
  const totalSlides = rawSlides.length;
  return rawSlides.map((slide, idx) => ({
    ...slide,
    slideIndex: idx,
    totalSlides,
  }));
}

export function sortSongsAlphabetically(songs: Song[]): Song[] {
  return [...songs].sort((a, b) =>
    a.title.localeCompare(b.title, undefined, { sensitivity: 'base', numeric: true })
  );
}

export function songToRawText(song: Song): string {
  if (typeof song.rawText === 'string' && song.rawText.trim().length > 0) {
    return song.rawText.trim();
  }
  return song.sections
    .map((sec) => `[${sec.title}]\n${sec.lyrics.join('\n')}`)
    .join('\n\n');
}

export interface SongImportPreview {
  song: Song;
  slideCount: number;
  warnings: string[];
  errors: string[];
}

export function parseSongTXT(
  text: string,
  meta?: { id?: string; title?: string; artist?: string; author?: string; language?: string; createdAt?: string; updatedAt?: string }
): SongImportPreview {
  const warnings: string[] = [];
  const errors: string[] = [];
  const normalized = text.replace(/\r/g, '').trim();

  if (!normalized) {
    const now = new Date().toISOString();
    const emptySong: Song = {
      id: meta?.id || `song-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      title: meta?.title?.trim() || 'Untitled Song',
      artist: meta?.artist?.trim() || '',
      author: meta?.author?.trim() || undefined,
      language: meta?.language?.trim() || 'English',
      rawText: '',
      sections: [],
      createdAt: meta?.createdAt || now,
      updatedAt: meta?.updatedAt || now,
    };
    return { song: emptySong, slideCount: 0, warnings, errors: ['No lyric lines provided.'] };
  }

  const rawLines = normalized.split('\n');
  const sections: SongSection[] = [];
  let currentTitle = 'Verse 1';
  let currentType: SongSectionType = 'verse';
  let currentLyrics: string[] = [];

  const flushSection = () => {
    const trimmedLines = currentLyrics.map((l) => l.trim());
    while (trimmedLines.length > 0 && trimmedLines[0] === '') trimmedLines.shift();
    while (trimmedLines.length > 0 && trimmedLines[trimmedLines.length - 1] === '') {
      trimmedLines.pop();
    }
    const hasContent = trimmedLines.some((l) => l.length > 0);
    if (hasContent) {
      sections.push({
        id: `sec-${sections.length + 1}-${Date.now()}`,
        type: currentType,
        title: currentTitle,
        lyrics: trimmedLines,
      });
    }
    currentLyrics = [];
  };

  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!line) {
      // Preserve intentional blank lines inside a section as slide-break markers
      if (currentLyrics.length > 0 && currentLyrics[currentLyrics.length - 1] !== '') {
        currentLyrics.push('');
      }
      continue;
    }

    if (isSectionHeading(line)) {
      flushSection();
      currentTitle = normalizeSectionHeading(line);
      currentType = inferSectionType(currentTitle);
      continue;
    }

    currentLyrics.push(line);
  }
  flushSection();

  if (sections.length === 0) {
    errors.push('No non-empty lyric lines were found.');
  }

  const now = new Date().toISOString();
  const song: Song = {
    id: meta?.id || `song-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    title: meta?.title?.trim() || 'Untitled Song',
    artist: meta?.artist?.trim() || '',
    author: meta?.author?.trim() || undefined,
    language: meta?.language?.trim() || 'English',
    rawText: normalized,
    sections,
    createdAt: meta?.createdAt || now,
    updatedAt: meta?.updatedAt || now,
  };

  const slides = computeSongSlides(song);
  return { song, slideCount: slides.length, warnings, errors };
}

function toIsoDate(val: unknown): string {
  if (typeof val === 'number' && Number.isFinite(val)) {
    return new Date(val).toISOString();
  }
  if (typeof val === 'string' && val.trim()) {
    const parsed = Date.parse(val);
    if (!Number.isNaN(parsed)) return new Date(parsed).toISOString();
  }
  return new Date().toISOString();
}

/**
 * Parses a song entry from either ET BSP backups or legacy Bible Song Pro backups
 * where songs have `text` and/or `normalizedLines` instead of `sections`.
 */
export function parseLegacyBackupSong(raw: any): Song | null {
  if (!raw || typeof raw !== 'object') return null;

  const id = String(raw.id || `song-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`).trim();
  const title = String(raw.title || 'Untitled Song').trim() || 'Untitled Song';
  const createdAt = toIsoDate(raw.createdAt);
  const updatedAt = toIsoDate(raw.updatedAt);

  if (Array.isArray(raw.sections) && raw.sections.length > 0) {
    const sections: SongSection[] = raw.sections
      .map((sec: any, idx: number): SongSection | null => {
        const lyrics: string[] = [];
        if (Array.isArray(sec?.lyrics)) {
          for (const rawItem of sec.lyrics) {
            const trimmed = String(rawItem ?? '').trim();
            if (!trimmed) {
              if (lyrics.length > 0 && lyrics[lyrics.length - 1] !== '') {
                lyrics.push('');
              }
            } else {
              lyrics.push(trimmed);
            }
          }
          while (lyrics.length > 0 && lyrics[lyrics.length - 1] === '') {
            lyrics.pop();
          }
        }
        if (!lyrics.some((l) => l.length > 0)) return null;
        const secTitle = String(sec?.title || `Section ${idx + 1}`).trim();
        return {
          id: String(sec?.id || `sec-${idx + 1}-${Date.now()}`),
          type: sec?.type || inferSectionType(secTitle),
          title: secTitle,
          lyrics,
          timestamps: Array.isArray(sec?.timestamps) ? sec.timestamps : undefined,
        };
      })
      .filter((s: SongSection | null): s is SongSection => s !== null);

    if (sections.length > 0) {
      return {
        id,
        title,
        artist: typeof raw.artist === 'string' ? raw.artist : '',
        author: typeof raw.author === 'string' ? raw.author : undefined,
        language: typeof raw.language === 'string' ? raw.language : 'English',
        rawText: typeof raw.rawText === 'string' ? raw.rawText : undefined,
        songbookDocId: typeof raw.songbookDocId === 'string' ? raw.songbookDocId : undefined,
        lastSyncedHash: typeof raw.lastSyncedHash === 'string' ? raw.lastSyncedHash : undefined,
        sections,
        createdAt,
        updatedAt,
      };
    }
  }

  const rawText =
    typeof raw.text === 'string' && raw.text.trim().length > 0
      ? raw.text
      : Array.isArray(raw.normalizedLines)
      ? raw.normalizedLines.map((l: unknown) => String(l ?? '')).join('\n')
      : '';

  if (!rawText.trim()) return null;

  const parsed = parseSongTXT(rawText, {
    id,
    title,
    artist: typeof raw.artist === 'string' ? raw.artist : '',
    author: typeof raw.author === 'string' ? raw.author : undefined,
    language: typeof raw.language === 'string' ? raw.language : 'English',
    createdAt,
    updatedAt,
  });

  if (parsed.song.sections.length === 0) return null;
  return {
    ...parsed.song,
    songbookDocId: typeof raw.songbookDocId === 'string' ? raw.songbookDocId : undefined,
    lastSyncedHash: typeof raw.lastSyncedHash === 'string' ? raw.lastSyncedHash : undefined,
  };
}

export function formatTimestamp(seconds?: number): string {
  if (seconds === undefined || Number.isNaN(seconds)) return '';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export interface LyricBreakResult {
  nextText: string;
  nextCursorPos: number;
}

/**
 * Inserts a blank-line slide break (`\n\n`) at the user's exact cursor location
 * without creating redundant triple newlines.
 */
export function insertLyricBreakAtLocation(text: string, rawCursorPos: number): LyricBreakResult {
  const pos = Math.max(0, Math.min(text.length, rawCursorPos));
  const before = text.slice(0, pos);
  const after = text.slice(pos);

  // If already at a blank line boundary, avoid adding extra redundant blank lines
  if (before.endsWith('\n\n') || (before.endsWith('\n') && after.startsWith('\n'))) {
    return { nextText: text, nextCursorPos: pos };
  }

  // Cursor at end of a line right before a single '\n' -> add one more '\n' to form blank line break
  if (after.startsWith('\n') && before.length > 0 && !before.endsWith('\n')) {
    const nextText = `${before}\n${after}`;
    return { nextText, nextCursorPos: pos + 1 };
  }

  // Cursor at start of a line right after a single '\n' -> add one more '\n' to form blank line break
  if (before.endsWith('\n') && after.length > 0 && !after.startsWith('\n')) {
    const nextText = `${before}\n${after}`;
    return { nextText, nextCursorPos: pos + 1 };
  }

  // Cursor at very start or very end of text
  if (before.length === 0) {
    const nextText = after.startsWith('\n') ? text : `\n${after}`;
    return { nextText, nextCursorPos: 0 };
  }
  if (after.length === 0) {
    const insertion = before.endsWith('\n') ? '\n' : '\n\n';
    const nextText = `${before}${insertion}`;
    return { nextText, nextCursorPos: nextText.length };
  }

  // Cursor inside the middle of a line -> split cleanly into two blocks separated by a blank line
  const cleanBefore = before.replace(/[ \t]+$/, '');
  const cleanAfter = after.replace(/^[ \t]+/, '');
  const nextText = `${cleanBefore}\n\n${cleanAfter}`;
  return { nextText, nextCursorPos: cleanBefore.length + 2 };
}

export interface LyricCursorLocationInfo {
  lineNumber: number;
  columnNumber: number;
  beforeOnLine: string;
  afterOnLine: string;
  prevLine: string | null;
  nextLine: string | null;
}

export function describeLyricCursorLocation(
  text: string,
  rawCursorPos: number
): LyricCursorLocationInfo {
  const pos = Math.max(0, Math.min(text.length, rawCursorPos));
  const before = text.slice(0, pos);
  const linesBefore = before.split('\n');
  const lineIdx = linesBefore.length - 1;
  const allLines = text.split('\n');
  const currentLine = allLines[lineIdx] ?? '';
  const col = linesBefore[lineIdx].length;

  return {
    lineNumber: lineIdx + 1,
    columnNumber: col + 1,
    beforeOnLine: currentLine.slice(0, col),
    afterOnLine: currentLine.slice(col),
    prevLine: lineIdx > 0 ? allLines[lineIdx - 1] : null,
    nextLine: lineIdx < allLines.length - 1 ? allLines[lineIdx + 1] : null,
  };
}

export interface RawTextSlideLocation {
  sectionTitle: string;
  lines: string[];
  lineNumbers: number[]; // 1-based line numbers in rawText
  startOffset: number; // Start of the slide's first line
  cursorOffset: number; // End of the slide's first line (ideal break spot between line 1 & 2)
  endOffset: number; // End of the slide's last line
}

/**
 * Maps a song slide index (e.g. the 2 lines currently displayed on screen) to its exact
 * character offsets and line numbers inside `rawText`, handling repeated sections and
 * intentional blank-line slide breaks identically to `parseSongTXT`.
 */
export function findSlideLocationInRawText(
  song: Song,
  rawText: string,
  targetSlideIndex: number
): RawTextSlideLocation | null {
  if (!rawText) return null;

  const slides = computeSongSlides(song);
  if (slides.length === 0) return null;

  const clampedIdx = Math.max(0, Math.min(slides.length - 1, targetSlideIndex));
  const targetSlide = slides[clampedIdx];
  const targetSectionIdx = song.sections.findIndex((s) => s.id === targetSlide.sectionId);

  let targetSlideInSectionIdx = 0;
  for (let i = 0; i < clampedIdx; i++) {
    if (slides[i].sectionId === targetSlide.sectionId) {
      targetSlideInSectionIdx += 1;
    }
  }

  interface RawLineEntry {
    lineIndex: number;
    text: string;
    trimmed: string;
    startOffset: number;
    endOffset: number;
  }

  const normalized = rawText.replace(/\r/g, '');
  const splitLines = normalized.split('\n');
  const rawLineEntries: RawLineEntry[] = [];
  let runningOffset = 0;
  for (let i = 0; i < splitLines.length; i++) {
    const text = splitLines[i];
    rawLineEntries.push({
      lineIndex: i,
      text,
      trimmed: text.trim(),
      startOffset: runningOffset,
      endOffset: runningOffset + text.length,
    });
    runningOffset += text.length + 1;
  }

  const parsedSections: Array<{ title: string; entries: RawLineEntry[] }> = [];
  let currentTitle = 'Verse 1';
  let currentEntries: RawLineEntry[] = [];

  const flush = () => {
    const copy = [...currentEntries];
    while (copy.length > 0 && copy[0].trimmed === '') copy.shift();
    while (copy.length > 0 && copy[copy.length - 1].trimmed === '') copy.pop();
    if (copy.some((e) => e.trimmed.length > 0)) {
      parsedSections.push({ title: currentTitle, entries: copy });
    }
    currentEntries = [];
  };

  for (const entry of rawLineEntries) {
    if (!entry.trimmed) {
      if (currentEntries.length > 0 && currentEntries[currentEntries.length - 1].trimmed !== '') {
        currentEntries.push(entry);
      }
      continue;
    }
    if (isSectionHeading(entry.trimmed)) {
      flush();
      currentTitle = normalizeSectionHeading(entry.trimmed);
      continue;
    }
    currentEntries.push(entry);
  }
  flush();

  if (targetSectionIdx >= 0 && targetSectionIdx < parsedSections.length) {
    const sec = parsedSections[targetSectionIdx];
    const groups: RawLineEntry[][] = [];
    let currentGroup: RawLineEntry[] = [];

    for (const entry of sec.entries) {
      if (!entry.trimmed) {
        if (currentGroup.length > 0) {
          groups.push(currentGroup);
          currentGroup = [];
        }
        continue;
      }
      currentGroup.push(entry);
    }
    if (currentGroup.length > 0) {
      groups.push(currentGroup);
    }

    const chunks: RawLineEntry[][] = [];
    for (const group of groups) {
      for (let i = 0; i < group.length; i += MAX_LINES_PER_SONG_SLIDE) {
        chunks.push(group.slice(i, i + MAX_LINES_PER_SONG_SLIDE));
      }
    }

    const matchedChunk = chunks[targetSlideInSectionIdx];
    if (matchedChunk && matchedChunk.length > 0) {
      const first = matchedChunk[0];
      const last = matchedChunk[matchedChunk.length - 1];
      return {
        sectionTitle: sec.title || targetSlide.sectionTitle,
        lines: matchedChunk.map((e) => e.trimmed),
        lineNumbers: matchedChunk.map((e) => e.lineIndex + 1),
        startOffset: first.startOffset,
        cursorOffset: first.endOffset,
        endOffset: last.endOffset,
      };
    }
  }

  // Fallback: match the first displayed line directly inside rawText
  const firstNeedle = targetSlide.lines[0]?.trim().toLowerCase();
  if (firstNeedle) {
    const matchedIdx = rawLineEntries.findIndex(
      (e) => e.trimmed.toLowerCase() === firstNeedle
    );
    if (matchedIdx >= 0) {
      const first = rawLineEntries[matchedIdx];
      const second =
        targetSlide.lines[1] &&
        rawLineEntries[matchedIdx + 1]?.trimmed.toLowerCase() ===
          targetSlide.lines[1].trim().toLowerCase()
          ? rawLineEntries[matchedIdx + 1]
          : null;
      const last = second || first;
      return {
        sectionTitle: targetSlide.sectionTitle,
        lines: second ? [first.trimmed, second.trimmed] : [first.trimmed],
        lineNumbers: second ? [first.lineIndex + 1, second.lineIndex + 1] : [first.lineIndex + 1],
        startOffset: first.startOffset,
        cursorOffset: first.endOffset,
        endOffset: last.endOffset,
      };
    }
  }

  return null;
}



