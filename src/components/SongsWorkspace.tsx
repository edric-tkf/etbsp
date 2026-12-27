import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Cloud,
  CornerDownLeft,
  Edit3,
  GitMerge,
  HelpCircle,
  Keyboard,
  Loader2,
  Music2,
  Plus,
  Save,
  ShieldCheck,
  Tag,
  Trash2,
  X,
} from 'lucide-react';
import type {
  DisplaySettings,
  EtOAuthUser,
  PresentationState,
  Song,
  SongCategory,
  SongDetailsPosition,
} from '../types/models';
import {
  computeSongSlides,
  describeLyricCursorLocation,
  findSlideLocationInRawText,
  insertLyricBreakAtLocation,
  parseSongTXT,
  songToRawText,
} from '../utils/songEngine';
import { OnScreenKeyboard, type OnScreenKeyAction } from './OnScreenKeyboard';

interface SongsWorkspaceProps {
  songs: Song[];
  totalSongCount: number;
  songCategory: SongCategory;
  onChangeSongCategory: (category: SongCategory) => void;
  selectedSongId: string;
  selectedSlideIndex: number;
  onSelectSong: (songId: string) => void;
  onProjectSongSlide: (song: Song, slideIndex: number) => void;
  onClearOutput: () => void;
  onUpdateSong: (updated: Song) => void;
  onCreateSong: (song: Song) => void;
  onDeleteSong: (songId: string) => void;
  presentation: PresentationState;
  displaySettings: DisplaySettings;
  onUpdateDisplaySettings: (patch: Partial<DisplaySettings>) => void;
  oauthUser: EtOAuthUser | null;
  isOAuthAuthorized: boolean;
  songbookAutoMerge: boolean;
  isSongbookSyncing: boolean;
  onMergeWithSongbookClick: () => void;
  onOpenOAuthModal: () => void;
  scrollToSectionRequest?: { sectionId: string; nonce: number } | null;
}

const LYRICS_PLACEHOLDER = `[Verse 1]
Verse 1 lyrics

[Verse 2]
Verse 2 lyrics

[Chorus]
Chorus lyrics`;

export const SongsWorkspace: React.FC<SongsWorkspaceProps> = ({
  songs,
  totalSongCount,
  songCategory,
  onChangeSongCategory,
  selectedSongId,
  selectedSlideIndex,
  onSelectSong,
  onProjectSongSlide,
  onClearOutput,
  onUpdateSong,
  onCreateSong,
  onDeleteSong,
  presentation,
  displaySettings,
  onUpdateDisplaySettings,
  oauthUser,
  isOAuthAuthorized,
  songbookAutoMerge,
  isSongbookSyncing,
  onMergeWithSongbookClick,
  onOpenOAuthModal,
  scrollToSectionRequest,
}) => {
  const [editorMode, setEditorMode] = useState<'none' | 'create' | 'edit'>('none');
  const [draftTitle, setDraftTitle] = useState('');
  const [draftArtist, setDraftArtist] = useState('');
  const [draftLyricsText, setDraftLyricsText] = useState('');
  const [draftError, setDraftError] = useState<string | null>(null);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [activeField, setActiveField] = useState<'title' | 'artist' | 'lyrics'>('lyrics');
  const [lyricsCursorPos, setLyricsCursorPos] = useState<number>(0);
  const [breakTooltipOpen, setBreakTooltipOpen] = useState(false);
  const [songDetailsMenuOpen, setSongDetailsMenuOpen] = useState(false);

  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const artistInputRef = useRef<HTMLInputElement | null>(null);
  const lyricsTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lyricsListRef = useRef<HTMLDivElement | null>(null);
  const sectionHeaderRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const activeSong = useMemo(
    () => songs.find((s) => s.id === selectedSongId) || songs[0] || null,
    [songs, selectedSongId]
  );

  const slides = useMemo(() => (activeSong ? computeSongSlides(activeSong) : []), [activeSong]);

  useEffect(() => {
    if (!scrollToSectionRequest || editorMode !== 'none') return;
    const container = lyricsListRef.current;
    const headerEl = sectionHeaderRefs.current[scrollToSectionRequest.sectionId];
    if (!container || !headerEl) return;

    const containerRect = container.getBoundingClientRect();
    const headerRect = headerEl.getBoundingClientRect();
    const targetTop = Math.max(0, container.scrollTop + (headerRect.top - containerRect.top));
    container.scrollTo({ top: targetTop, behavior: 'smooth' });
  }, [scrollToSectionRequest, editorMode, activeSong?.id]);

  const isOnScreenLive = Boolean(
    activeSong &&
      presentation.isLive &&
      presentation.activeType === 'song' &&
      presentation.song?.songId === activeSong.id
  );

  const onScreenSlideIndex = useMemo(() => {
    if (!activeSong || slides.length === 0) return -1;
    if (isOnScreenLive && typeof presentation.song?.slideIndex === 'number') {
      return Math.max(0, Math.min(slides.length - 1, presentation.song.slideIndex));
    }
    return Math.max(0, Math.min(slides.length - 1, selectedSlideIndex));
  }, [activeSong, slides.length, isOnScreenLive, presentation.song?.slideIndex, selectedSlideIndex]);

  const onScreenSlide =
    onScreenSlideIndex >= 0 && onScreenSlideIndex < slides.length
      ? slides[onScreenSlideIndex]
      : null;

  const focusTextareaAtOffset = (cursorOffset: number, lineNumber?: number) => {
    window.requestAnimationFrame(() => {
      const target = lyricsTextareaRef.current;
      if (!target) return;
      target.focus();
      target.setSelectionRange(cursorOffset, cursorOffset);
      if (typeof lineNumber === 'number' && lineNumber > 0) {
        const computed = window.getComputedStyle(target);
        const lineHeightPx = parseFloat(computed.lineHeight) || 22;
        const targetScrollTop = Math.max(
          0,
          (lineNumber - 1) * lineHeightPx - target.clientHeight * 0.35
        );
        target.scrollTop = targetScrollTop;
      }
    });
  };

  const draftPreview = useMemo(() => {
    if (editorMode === 'none' || !draftLyricsText.trim()) return null;
    return parseSongTXT(draftLyricsText, {
      title: draftTitle || 'Untitled Song',
      artist: draftArtist,
    });
  }, [editorMode, draftLyricsText, draftTitle, draftArtist]);

  const draftOnScreenLoc = useMemo(() => {
    if (editorMode !== 'edit' || !activeSong || onScreenSlideIndex < 0) return null;
    return findSlideLocationInRawText(activeSong, draftLyricsText, onScreenSlideIndex);
  }, [editorMode, activeSong, draftLyricsText, onScreenSlideIndex]);

  const startCreating = () => {
    setDraftTitle('');
    setDraftArtist('');
    setDraftLyricsText('');
    setDraftError(null);
    setLyricsCursorPos(0);
    setBreakTooltipOpen(false);
    setActiveField('title');
    setEditorMode('create');
  };

  const startEditing = () => {
    if (!activeSong) return;
    const raw = songToRawText(activeSong);
    const loc =
      onScreenSlideIndex >= 0
        ? findSlideLocationInRawText(activeSong, raw, onScreenSlideIndex)
        : null;
    const initialCursorPos = loc ? loc.cursorOffset : 0;

    setDraftTitle(activeSong.title);
    setDraftArtist(activeSong.artist || '');
    setDraftLyricsText(raw);
    setDraftError(null);
    setLyricsCursorPos(initialCursorPos);
    setBreakTooltipOpen(false);
    setActiveField('lyrics');
    setEditorMode('edit');

    focusTextareaAtOffset(initialCursorPos, loc?.lineNumbers[0]);
  };

  const handleJumpToOnScreenLocation = () => {
    if (!draftOnScreenLoc) return;
    setActiveField('lyrics');
    setLyricsCursorPos(draftOnScreenLoc.cursorOffset);
    focusTextareaAtOffset(draftOnScreenLoc.cursorOffset, draftOnScreenLoc.lineNumbers[0]);
  };

  const syncLyricsCursorFromTextarea = () => {
    const el = lyricsTextareaRef.current;
    if (!el) return;
    setLyricsCursorPos(el.selectionStart ?? draftLyricsText.length);
  };

  const handleInsertLineBreakAtCurrentLocation = () => {
    const el = lyricsTextareaRef.current;
    const rawPos = el ? (el.selectionStart ?? lyricsCursorPos) : lyricsCursorPos;
    const { nextText, nextCursorPos } = insertLyricBreakAtLocation(draftLyricsText, rawPos);
    setDraftLyricsText(nextText);
    setDraftError(null);
    setActiveField('lyrics');
    setLyricsCursorPos(nextCursorPos);
    window.requestAnimationFrame(() => {
      const target = lyricsTextareaRef.current;
      if (!target) return;
      target.focus();
      target.setSelectionRange(nextCursorPos, nextCursorPos);
    });
  };

  const cursorInfo = useMemo(
    () => describeLyricCursorLocation(draftLyricsText, lyricsCursorPos),
    [draftLyricsText, lyricsCursorPos]
  );

  const handleSave = () => {
    const trimmedTitle = draftTitle.trim();
    if (!trimmedTitle) {
      setDraftError('Please enter a song title.');
      return;
    }

    const parsed = parseSongTXT(draftLyricsText, {
      id: editorMode === 'edit' && activeSong ? activeSong.id : undefined,
      title: trimmedTitle,
      artist: draftArtist.trim(),
      createdAt: editorMode === 'edit' && activeSong ? activeSong.createdAt : undefined,
    });

    if (parsed.errors.length > 0 || parsed.song.sections.length === 0) {
      setDraftError(parsed.errors[0] || 'Please enter at least one lyric line.');
      return;
    }

    const finalSong: Song =
      editorMode === 'edit' && activeSong
        ? {
            ...parsed.song,
            songbookDocId: activeSong.songbookDocId,
            lastSyncedHash: activeSong.lastSyncedHash,
          }
        : parsed.song;

    if (editorMode === 'create') {
      onCreateSong(finalSong);
      onSelectSong(finalSong.id);
    } else if (editorMode === 'edit' && activeSong) {
      onUpdateSong(finalSong);
    }

    setEditorMode('none');
    setKeyboardOpen(false);
    setDraftError(null);
  };

  const applyOnScreenKey = (action: OnScreenKeyAction) => {
    const el =
      activeField === 'title'
        ? titleInputRef.current
        : activeField === 'artist'
        ? artistInputRef.current
        : lyricsTextareaRef.current;
    const currentValue =
      activeField === 'title'
        ? draftTitle
        : activeField === 'artist'
        ? draftArtist
        : draftLyricsText;
    const setValue =
      activeField === 'title'
        ? setDraftTitle
        : activeField === 'artist'
        ? setDraftArtist
        : setDraftLyricsText;

    const start = el?.selectionStart ?? currentValue.length;
    const end = el?.selectionEnd ?? currentValue.length;

    const setCaretLater = (pos: number) => {
      window.requestAnimationFrame(() => {
        if (!el) return;
        el.focus();
        el.setSelectionRange(pos, pos);
      });
    };

    if (action.type === 'arrow') {
      if (action.direction === 'left') {
        const nextPos = start !== end ? start : Math.max(0, start - 1);
        setCaretLater(nextPos);
        return;
      }
      if (action.direction === 'right') {
        const nextPos = start !== end ? end : Math.min(currentValue.length, end + 1);
        setCaretLater(nextPos);
        return;
      }
      if (activeField === 'lyrics') {
        const beforeCaret = currentValue.slice(0, start);
        const linesBefore = beforeCaret.split('\n');
        const curLineIdx = linesBefore.length - 1;
        const curCol = linesBefore[curLineIdx].length;
        const allLines = currentValue.split('\n');

        const targetLineIdx =
          action.direction === 'up'
            ? Math.max(0, curLineIdx - 1)
            : Math.min(allLines.length - 1, curLineIdx + 1);

        let offset = 0;
        for (let i = 0; i < targetLineIdx; i++) {
          offset += allLines[i].length + 1;
        }
        offset += Math.min(curCol, allLines[targetLineIdx].length);
        setCaretLater(offset);
      }
      return;
    }

    if (action.type === 'backspace') {
      if (start !== end) {
        const next = currentValue.slice(0, start) + currentValue.slice(end);
        setValue(next);
        setDraftError(null);
        setCaretLater(start);
      } else if (start > 0) {
        const next = currentValue.slice(0, start - 1) + currentValue.slice(start);
        setValue(next);
        setDraftError(null);
        setCaretLater(start - 1);
      }
      return;
    }

    if (action.type === 'enter' && activeField === 'title') {
      setActiveField('artist');
      window.requestAnimationFrame(() => {
        artistInputRef.current?.focus();
      });
      return;
    }

    if (action.type === 'enter' && activeField === 'artist') {
      setActiveField('lyrics');
      window.requestAnimationFrame(() => {
        lyricsTextareaRef.current?.focus();
      });
      return;
    }

    const inserted =
      action.type === 'char'
        ? action.value
        : action.type === 'enter'
        ? '\n'
        : action.type === 'tab'
        ? '  '
        : ' ';

    const next = currentValue.slice(0, start) + inserted + currentValue.slice(end);
    const nextPos = start + inserted.length;
    setValue(next);
    if (activeField === 'lyrics') {
      setLyricsCursorPos(nextPos);
    }
    setDraftError(null);
    setCaretLater(nextPos);
  };

  if (editorMode !== 'none') {
    return (
      <div className="flex flex-col h-full gap-2">
        <div className="rounded-lg bg-[#171b22] border border-[#2c323d] px-3 py-2.5 flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-white truncate">
            {editorMode === 'create' ? 'New Song' : `Edit Song: ${activeSong?.title || ''}`}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                setKeyboardOpen((prev) => !prev);
                window.requestAnimationFrame(() => {
                  const targetEl =
                    activeField === 'title'
                      ? titleInputRef.current
                      : activeField === 'artist'
                      ? artistInputRef.current
                      : lyricsTextareaRef.current;
                  targetEl?.focus();
                });
              }}
              className={`px-2.5 py-1.5 rounded border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                keyboardOpen
                  ? 'bg-blue-600/20 border-blue-500 text-blue-200'
                  : 'bg-[#20242c] hover:bg-[#252a33] border-[#2c323d] text-slate-200'
              }`}
            >
              <Keyboard className="w-3.5 h-3.5 text-blue-400" />
              <span>On-Screen Keyboard</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setEditorMode('none');
                setKeyboardOpen(false);
                setDraftError(null);
              }}
              className="px-3 py-1.5 rounded bg-[#252a33] text-xs text-slate-300 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              className="px-3.5 py-1.5 rounded bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-1.5"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Song</span>
            </button>
          </div>
        </div>

        <div className="flex-1 min-h-0 rounded-lg bg-[#171b22] border border-[#2c323d] p-3 flex flex-col gap-2.5 overflow-hidden">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 shrink-0">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">Song Title</label>
              <input
                ref={titleInputRef}
                type="text"
                value={draftTitle}
                onFocus={() => setActiveField('title')}
                onChange={(e) => {
                  setDraftTitle(e.target.value);
                  setDraftError(null);
                }}
                placeholder="Enter song title..."
                className="w-full rounded bg-[#11141a] border border-[#2c323d] px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Artists (comma-separated)
              </label>
              <input
                ref={artistInputRef}
                type="text"
                value={draftArtist}
                onFocus={() => setActiveField('artist')}
                onChange={(e) => {
                  setDraftArtist(e.target.value);
                  setDraftError(null);
                }}
                placeholder="e.g. Elevation Worship, Brandon Lake"
                className="w-full rounded bg-[#11141a] border border-[#2c323d] px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="flex-1 min-h-0 flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-slate-300">
                  Lyrics (Use [Verse 1], [Chorus], [Bridge] — blank line starts a new slide)
                </label>
                {draftPreview && (
                  <span className="text-xs font-mono-tabular text-slate-400">
                    · {draftPreview.song.sections.length} sections
                  </span>
                )}
              </div>

              <div className="relative flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={handleInsertLineBreakAtCurrentLocation}
                  className="px-2.5 py-1 rounded bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/50 text-xs font-semibold text-blue-200 flex items-center gap-1.5 transition-colors"
                >
                  <CornerDownLeft className="w-3.5 h-3.5 text-blue-300" />
                  <span>Add Line Break at Current Location</span>
                </button>
                <button
                  type="button"
                  onClick={() => setBreakTooltipOpen((prev) => !prev)}
                  aria-label="How Add Line Break at Current Location works"
                  aria-expanded={breakTooltipOpen}
                  className={`p-1.5 rounded border transition-colors ${
                    breakTooltipOpen
                      ? 'bg-blue-600 border-blue-500 text-white'
                      : 'bg-[#20242c] hover:bg-[#252a33] border-[#2c323d] text-slate-300'
                  }`}
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                </button>

                {breakTooltipOpen && (
                  <div className="absolute right-0 top-full mt-2 z-40 w-[340px] sm:w-[400px] rounded-xl bg-[#141820] border border-[#323a48] shadow-2xl p-3.5 text-left space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">
                        How Line Break Works
                      </span>
                      <button
                        type="button"
                        onClick={() => setBreakTooltipOpen(false)}
                        className="p-1 rounded hover:bg-[#20242c] text-slate-400 hover:text-white"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p className="text-[11px] text-slate-300 leading-relaxed">
                      Inserts a blank line right at your flashing cursor marker (<span className="text-amber-300 font-bold">│</span>), forcing the next line onto a new slide.
                    </p>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div className="rounded-lg bg-[#0d1118] border border-[#252a33] p-2.5">
                        <div className="text-[10px] font-semibold text-slate-400 mb-1">
                          Before
                        </div>
                        <div className="font-mono-tabular text-slate-200 leading-relaxed">
                          <div>
                            Ive got Joy<span className="text-amber-300 font-bold">│</span>
                          </div>
                          <div>Joy of the Lord</div>
                          <div>Giving me strength</div>
                        </div>
                      </div>
                      <div className="rounded-lg bg-[#0d1118] border border-blue-500/40 p-2.5">
                        <div className="text-[10px] font-semibold text-blue-300 mb-1">
                          After Clicking
                        </div>
                        <div className="font-mono-tabular text-slate-200 leading-relaxed">
                          <div>Ive got Joy</div>
                          <div className="text-blue-400 italic text-[10px] py-0.5">
                            — slide break —
                          </div>
                          <div>Joy of the Lord</div>
                          <div>Giving me strength</div>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Obvious Current Location Strip (anchored to on-screen lyrics & live cursor) */}
            <div className="rounded bg-[#11141a] border border-[#252a33] px-2.5 py-2 space-y-1.5 text-[11px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-amber-300 font-semibold shrink-0">
                    Current Location (Line {cursorInfo.lineNumber}):
                  </span>
                  {draftOnScreenLoc &&
                    lyricsCursorPos >= draftOnScreenLoc.startOffset &&
                    lyricsCursorPos <= draftOnScreenLoc.endOffset && (
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
                          isOnScreenLive
                            ? 'bg-red-600/20 text-red-300 border border-red-500/40'
                            : 'bg-blue-600/20 text-blue-300 border border-blue-500/40'
                        }`}
                      >
                        {isOnScreenLive ? 'On Screen' : 'Selected Slide'} · {draftOnScreenLoc.sectionTitle}
                      </span>
                    )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {draftOnScreenLoc &&
                    (lyricsCursorPos < draftOnScreenLoc.startOffset ||
                      lyricsCursorPos > draftOnScreenLoc.endOffset) && (
                      <button
                        type="button"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={handleJumpToOnScreenLocation}
                        className="px-2 py-0.5 rounded bg-blue-600/20 hover:bg-blue-600/30 border border-blue-500/50 text-[10px] font-semibold text-blue-200 transition-colors"
                      >
                        Go to {isOnScreenLive ? 'On-Screen' : 'Selected'} Slide
                      </button>
                    )}
                  <span className="text-[10px] text-slate-400 hidden sm:inline">
                    Break inserts at the amber bar │
                  </span>
                </div>
              </div>

              <div className="font-mono-tabular text-slate-200 leading-snug space-y-0.5">
                {draftOnScreenLoc &&
                lyricsCursorPos >= draftOnScreenLoc.startOffset &&
                lyricsCursorPos <= draftOnScreenLoc.endOffset &&
                draftOnScreenLoc.lines.length >= 2 ? (
                  draftOnScreenLoc.lineNumbers.map((lineNum, idx) => {
                    const isCursorLine = cursorInfo.lineNumber === lineNum;
                    const lineText = draftOnScreenLoc.lines[idx] || '';
                    return (
                      <div
                        key={lineNum}
                        className={`flex items-center gap-2 truncate ${
                          isCursorLine ? 'text-white' : 'text-slate-400'
                        }`}
                      >
                        <span className="text-[10px] text-slate-500 w-6 shrink-0">
                          L{lineNum}
                        </span>
                        <span className="truncate">
                          {isCursorLine ? (
                            <>
                              {cursorInfo.beforeOnLine || (
                                <span className="text-slate-500 italic">start of line</span>
                              )}
                              <span
                                className="inline-block w-0.5 h-3.5 bg-amber-400 align-middle mx-0.5 animate-pulse"
                                aria-hidden="true"
                              />
                              {cursorInfo.afterOnLine}
                            </>
                          ) : (
                            lineText
                          )}
                        </span>
                      </div>
                    );
                  })
                ) : (
                  <div className="flex items-center gap-2 truncate">
                    <span className="text-[10px] text-slate-500 w-6 shrink-0">
                      L{cursorInfo.lineNumber}
                    </span>
                    <span className="truncate">
                      {cursorInfo.beforeOnLine || (
                        <span className="text-slate-500 italic">start of line</span>
                      )}
                      <span
                        className="inline-block w-0.5 h-3.5 bg-amber-400 align-middle mx-0.5 animate-pulse"
                        aria-hidden="true"
                      />
                      {cursorInfo.afterOnLine}
                    </span>
                  </div>
                )}
              </div>

              {onScreenSlide &&
                draftOnScreenLoc &&
                (lyricsCursorPos < draftOnScreenLoc.startOffset ||
                  lyricsCursorPos > draftOnScreenLoc.endOffset) && (
                  <div className="pt-1 border-t border-[#252a33]/80 flex items-center gap-2 text-[10px] text-slate-400 truncate">
                    <span className="shrink-0 font-semibold text-slate-300">
                      {isOnScreenLive ? 'On Screen:' : 'Selected:'}
                    </span>
                    <span className="font-mono-tabular truncate">
                      {onScreenSlide.lines.join('  /  ')}
                    </span>
                  </div>
                )}
            </div>

            <textarea
              ref={lyricsTextareaRef}
              value={draftLyricsText}
              onFocus={() => {
                setActiveField('lyrics');
                syncLyricsCursorFromTextarea();
              }}
              onClick={syncLyricsCursorFromTextarea}
              onKeyUp={syncLyricsCursorFromTextarea}
              onSelect={syncLyricsCursorFromTextarea}
              onChange={(e) => {
                setDraftLyricsText(e.target.value);
                setLyricsCursorPos(e.target.selectionStart ?? e.target.value.length);
                setDraftError(null);
              }}
              placeholder={LYRICS_PLACEHOLDER}
              className="flex-1 min-h-[120px] w-full rounded bg-[#11141a] border border-[#2c323d] p-3 text-sm text-slate-100 leading-relaxed focus:outline-none focus:border-blue-500 resize-none font-mono-tabular caret-amber-400"
            />
          </div>

          {draftError && (
            <div className="rounded bg-red-950/40 border border-red-900/60 px-3 py-2 text-xs text-red-300 shrink-0">
              {draftError}
            </div>
          )}

          {keyboardOpen && (
            <OnScreenKeyboard
              activeTargetLabel={
                activeField === 'title'
                  ? 'Song Title'
                  : activeField === 'artist'
                  ? 'Artists'
                  : 'Lyrics'
              }
              onKeyAction={applyOnScreenKey}
              onClose={() => setKeyboardOpen(false)}
            />
          )}
        </div>
      </div>
    );
  }

  const autoMergeActive = songbookAutoMerge && isOAuthAuthorized;

  const renderSongbookSyncButton = () => (
    <button
      type="button"
      disabled={isSongbookSyncing}
      onClick={onMergeWithSongbookClick}
      title={
        autoMergeActive
          ? 'Auto Merge active — click to disable automatic cross-sync with Songbook'
          : 'Merge & cross-sync songs with Songbook (pnw-lyrics)'
      }
      className={`px-3 py-1.5 rounded border text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-60 ${
        autoMergeActive
          ? 'bg-emerald-600/20 hover:bg-emerald-600/30 border-emerald-500/60 text-emerald-200'
          : 'bg-blue-600/20 hover:bg-blue-600/30 border-blue-500/50 text-blue-200'
      }`}
    >
      {isSongbookSyncing ? (
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
      ) : autoMergeActive ? (
        <>
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
          <Cloud className="w-3.5 h-3.5 text-emerald-300" />
        </>
      ) : (
        <GitMerge className="w-3.5 h-3.5 text-blue-300" />
      )}
      <span>{autoMergeActive ? 'Auto Merge' : 'Merge with Songbook'}</span>
    </button>
  );

  if (!activeSong) {
    const isCategoryEmpty = totalSongCount > 0;
    const otherCategory: SongCategory = songCategory === 'demos' ? 'general' : 'demos';
    const otherLabel = otherCategory === 'demos' ? 'Demos' : 'General';
    return (
      <div className="h-full rounded-lg bg-[#171b22] border border-[#2c323d] flex flex-col items-center justify-center p-6 text-center">
        <Music2 className="w-9 h-9 text-slate-500 mb-3" />
        <h3 className="text-sm font-semibold text-white">
          {isCategoryEmpty
            ? songCategory === 'demos'
              ? 'No Songs in Demos'
              : 'No Songs in General'
            : 'Your Song Library Is Empty'}
        </h3>
        <p className="text-xs text-slate-400 mt-1 max-w-sm">
          {isCategoryEmpty
            ? songCategory === 'demos'
              ? 'Songs with author Demos, Planetshakers, or planetboom are automatically grouped under Demos.'
              : 'All songs except those by Demos, Planetshakers, or planetboom appear under General.'
            : 'Create a song with section tags like [Verse 1] and [Chorus], merge with Songbook, or restore a backup in Settings.'}
        </p>
        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={startCreating}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            <span>New Song</span>
          </button>
          {isCategoryEmpty && (
            <button
              type="button"
              onClick={() => onChangeSongCategory(otherCategory)}
              className="px-3 py-2 rounded-lg bg-[#20242c] hover:bg-[#252a33] border border-[#2c323d] text-xs font-medium text-slate-200"
            >
              Switch to {otherLabel}
            </button>
          )}
          {renderSongbookSyncButton()}
          <button
            type="button"
            onClick={onOpenOAuthModal}
            className="px-3 py-2 rounded-lg bg-[#20242c] hover:bg-[#252a33] border border-[#2c323d] text-xs font-medium text-slate-200 flex items-center gap-1.5"
          >
            <ShieldCheck
              className={`w-3.5 h-3.5 ${isOAuthAuthorized ? 'text-emerald-400' : 'text-slate-400'}`}
            />
            <span>{isOAuthAuthorized && oauthUser ? oauthUser.email : 'ET OAuth'}</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-full gap-2">
      {/* Header Toolbar */}
      <div className="rounded-lg bg-[#171b22] border border-[#2c323d] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm font-bold text-white truncate">{activeSong.title}</h2>
            <span
              className={`px-1.5 py-0.5 rounded text-[11px] font-semibold border shrink-0 ${
                songCategory === 'demos'
                  ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                  : 'bg-[#20242c] border-[#2c323d] text-slate-300'
              }`}
            >
              {songCategory === 'demos' ? 'Demos' : 'General'}
            </span>
            {activeSong.artist?.trim() && (
              <span className="text-xs text-slate-400 truncate">· {activeSong.artist}</span>
            )}
          </div>
          <div className="text-xs text-slate-400">
            Click any lyric row to project · click again while live to hide
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {/* Show Song Details Toggle & Corner Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setSongDetailsMenuOpen((prev) => !prev)}
              aria-expanded={songDetailsMenuOpen}
              className={`px-2.5 py-1.5 rounded border text-xs font-medium flex items-center gap-1.5 transition-colors ${
                displaySettings.showSongDetails
                  ? 'bg-blue-600/20 border-blue-500 text-blue-200'
                  : 'bg-[#20242c] hover:bg-[#252a33] border-[#2c323d] text-slate-300'
              }`}
            >
              <Tag className="w-3.5 h-3.5 text-blue-400" />
              <span>Song Details</span>
            </button>

            {songDetailsMenuOpen && (
              <div className="absolute right-0 top-full mt-2 z-40 w-64 rounded-xl bg-[#141820] border border-[#323a48] shadow-2xl p-3 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-white">Show Song Details</span>
                  <button
                    type="button"
                    onClick={() => setSongDetailsMenuOpen(false)}
                    className="p-1 rounded hover:bg-[#20242c] text-slate-400 hover:text-white"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
                  <span>Show on Song Slides</span>
                  <input
                    type="checkbox"
                    checked={Boolean(displaySettings.showSongDetails)}
                    onChange={(e) =>
                      onUpdateDisplaySettings({ showSongDetails: e.target.checked })
                    }
                    className="accent-blue-500"
                  />
                </label>

                <label className="flex items-center justify-between gap-2 text-xs text-slate-200 cursor-pointer">
                  <span>Show Artist Name</span>
                  <input
                    type="checkbox"
                    checked={displaySettings.showSongArtist !== false}
                    onChange={(e) =>
                      onUpdateDisplaySettings({ showSongArtist: e.target.checked })
                    }
                    className="accent-blue-500"
                  />
                </label>

                <div className="space-y-1.5">
                  <div className="text-[11px] font-medium text-slate-400">Corner Position</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { id: 'top-left', label: 'Top Left' },
                        { id: 'top-right', label: 'Top Right' },
                        { id: 'bottom-left', label: 'Bottom Left' },
                        { id: 'bottom-right', label: 'Bottom Right' },
                      ] as Array<{ id: SongDetailsPosition; label: string }>
                    ).map((pos) => {
                      const activePos = (displaySettings.songDetailsPosition || 'bottom-left') === pos.id;
                      return (
                        <button
                          key={pos.id}
                          type="button"
                          onClick={() =>
                            onUpdateDisplaySettings({
                              songDetailsPosition: pos.id,
                              showSongDetails: true,
                            })
                          }
                          className={`px-2 py-1.5 rounded text-[11px] font-medium border transition-colors ${
                            activePos
                              ? 'bg-blue-600 border-blue-500 text-white'
                              : 'bg-[#1b2029] border-[#2c323d] text-slate-300 hover:text-white'
                          }`}
                        >
                          {pos.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {renderSongbookSyncButton()}
          <button
            type="button"
            onClick={onOpenOAuthModal}
            title={
              isOAuthAuthorized && oauthUser
                ? `Signed in as ${oauthUser.email}`
                : 'Sign in with ET OAuth'
            }
            className="px-2.5 py-1.5 rounded bg-[#20242c] hover:bg-[#252a33] border border-[#2c323d] text-xs font-medium text-slate-300 flex items-center gap-1.5"
          >
            <ShieldCheck
              className={`w-3.5 h-3.5 ${isOAuthAuthorized ? 'text-emerald-400' : 'text-slate-400'}`}
            />
            <span className="hidden xl:inline max-w-[140px] truncate">
              {isOAuthAuthorized && oauthUser ? oauthUser.email : 'ET OAuth'}
            </span>
          </button>
          <button
            type="button"
            onClick={startCreating}
            className="px-3 py-1.5 rounded bg-[#20242c] hover:bg-[#252a33] border border-[#2c323d] text-xs font-medium text-slate-200 flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New</span>
          </button>
          <button
            type="button"
            onClick={startEditing}
            className="px-3 py-1.5 rounded bg-[#20242c] hover:bg-[#252a33] border border-[#2c323d] text-xs font-medium text-slate-200 flex items-center gap-1.5"
          >
            <Edit3 className="w-3.5 h-3.5 text-blue-400" />
            <span>Edit</span>
          </button>
          <button
            type="button"
            onClick={() => onDeleteSong(activeSong.id)}
            aria-label="Delete song"
            className="p-2 rounded bg-[#20242c] hover:bg-red-950/60 border border-[#2c323d] text-slate-400 hover:text-red-300 transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Roomy List Format with clear section dividers between adjacent cells */}
      <div
        ref={lyricsListRef}
        className="flex-1 overflow-y-auto rounded-lg bg-[#171b22] border border-[#2c323d]"
      >
        {slides.map((slide, idx) => {
          const isNewSection = idx === 0 || slide.sectionId !== slides[idx - 1].sectionId;
          const isSelected = slide.slideIndex === selectedSlideIndex;
          const isLiveSlide =
            presentation.isLive &&
            presentation.activeType === 'song' &&
            presentation.song?.songId === activeSong.id &&
            presentation.song?.slideIndex === slide.slideIndex;

          const sectionAccentClass =
            slide.sectionType === 'chorus'
              ? 'bg-amber-400 text-amber-300'
              : slide.sectionType === 'bridge'
              ? 'bg-purple-400 text-purple-300'
              : slide.sectionType === 'pre-chorus'
              ? 'bg-sky-400 text-sky-300'
              : slide.sectionType === 'tag' || slide.sectionType === 'outro' || slide.sectionType === 'ending'
              ? 'bg-emerald-400 text-emerald-300'
              : 'bg-blue-400 text-blue-300';

          const [barColorClass, labelColorClass] = sectionAccentClass.split(' ');

          return (
            <React.Fragment key={slide.id}>
              {isNewSection && (
                <div
                  ref={(el) => {
                    if (el) {
                      sectionHeaderRefs.current[slide.sectionId] = el;
                    } else {
                      delete sectionHeaderRefs.current[slide.sectionId];
                    }
                  }}
                  className={`px-3.5 py-2 bg-[#12161e] flex items-center gap-2 border-b border-[#252a33] ${
                    idx > 0 ? 'border-t-2 border-t-[#2c323d]' : ''
                  }`}
                >
                  <span className={`w-1.5 h-3.5 rounded-full shrink-0 ${barColorClass}`} />
                  <span className={`text-xs font-bold uppercase tracking-wider shrink-0 ${labelColorClass}`}>
                    {slide.sectionTitle}
                  </span>
                  <div className="flex-1 h-px bg-[#252a33]" />
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  if (isLiveSlide) {
                    onClearOutput();
                  } else {
                    onProjectSongSlide(activeSong, slide.slideIndex);
                  }
                }}
                title={isLiveSlide ? 'Click again to hide lyric' : 'Click to project lyric'}
                style={{ minHeight: 'var(--bsp-row-height-px, 54px)' }}
                className={`w-full text-left px-3.5 py-3 flex items-center justify-between gap-3 border-b border-[#252a33] last:border-b-0 transition-colors cursor-pointer ${
                  isLiveSlide
                    ? 'bg-red-950/40 text-white border-l-2 border-l-red-500'
                    : isSelected
                    ? 'bg-[#20242c] text-white border-l-2 border-l-blue-500'
                    : 'hover:bg-[#20242c]/80 text-slate-200'
                }`}
              >
                <div className="flex-1 min-w-0 space-y-1">
                  {slide.lines.slice(0, 2).map((line, i) => (
                    <div
                      key={i}
                      style={{ fontSize: 'var(--bsp-ui-font-px, 14.5px)' }}
                      className="font-medium text-slate-100 leading-snug"
                    >
                      {line}
                    </div>
                  ))}
                </div>

                {isLiveSlide && (
                  <span className="text-xs font-bold text-red-400 tracking-wide shrink-0">
                    LIVE
                  </span>
                )}
              </button>
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );
};
