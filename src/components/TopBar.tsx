import React, { useState } from 'react';
import { FolderOpen, Library, Moon, PlaySquare, Plus, Sun } from 'lucide-react';
import type { SheetTheme } from '../types';

interface TopBarProps {
  onQuickLookup: (url: string) => void;
  onOpenAddModal: (initialUrl?: string) => void;
  onImportTab: () => void;
  isLibraryOpen: boolean;
  onToggleLibrary: () => void;
  sheetTheme: SheetTheme;
  onToggleSheetTheme: () => void;
  songCount: number;
}

export function TopBar({
  onQuickLookup,
  onOpenAddModal,
  onImportTab,
  isLibraryOpen,
  onToggleLibrary,
  sheetTheme,
  onToggleSheetTheme,
  songCount,
}: TopBarProps) {
  const [urlInput, setUrlInput] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) {
      onOpenAddModal();
      return;
    }
    onQuickLookup(trimmed);
    setUrlInput('');
  };

  return (
    <header className="top-bar">
      <div className="brand no-drag">
        <div className="brand-mark">LT</div>
        <span>LocalTab</span>
      </div>

      <form className="url-bar" onSubmit={handleSubmit}>
        <PlaySquare size={15} color="#ef4444" style={{ flexShrink: 0 }} />
        <input
          type="text"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="Paste YouTube URL (opens local cache or downloads .mp3)..."
          aria-label="YouTube URL"
        />
        <button type="submit" className="btn btn-primary" style={{ padding: '5px 10px' }}>
          Open
        </button>
      </form>

      <div className="top-actions no-drag">
        <button type="button" className="btn btn-secondary" onClick={() => onOpenAddModal()} title="Add Song from YouTube">
          <Plus size={14} />
          Add Song
        </button>
        <button type="button" className="btn btn-ghost" onClick={onImportTab} title="Open local .gp / MusicXML tab file">
          <FolderOpen size={15} />
          Open .gp
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          onClick={onToggleSheetTheme}
          title={sheetTheme === 'light' ? 'Switch to dark tab sheet' : 'Switch to light paper tab sheet'}
        >
          {sheetTheme === 'light' ? <Moon size={15} /> : <Sun size={15} />}
        </button>
        <button
          type="button"
          className={`btn btn-ghost ${isLibraryOpen ? 'active' : ''}`}
          onClick={onToggleLibrary}
          title="Toggle local library"
        >
          <Library size={15} />
          Library
          {songCount > 0 && <span className="badge accent">{songCount}</span>}
        </button>
      </div>
    </header>
  );
}
