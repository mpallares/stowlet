import { useState } from 'react';
import type { Folder } from '@/db';
import { childrenOf, descendantIds } from '@/store/stowletStore';
import { useStowlet } from '@/store/context';
import { can } from '@/entitlements';
import { ColorPicker } from './ColorPicker';
import { dropTargetClass, readDragKey, useDropTarget } from './dnd';
import { IconChevron, IconDownload, IconFolder, IconMore } from './icons';
import { InlineInput } from './InlineInput';
import { Menu, MenuItem, MenuLabel, MenuSeparator, ProBadge } from './Menu';

interface Props {
  folder: Folder;
  depth: number;
}

export function FolderNode({ folder, depth }: Props) {
  const folders = useStowlet((s) => s.folders);
  const items = useStowlet((s) => s.items);
  const vendorId = useStowlet((s) => s.vendorId);
  const view = useStowlet((s) => s.view);
  const expanded = useStowlet((s) => s.expanded[folder.id] ?? true);
  const toggleExpanded = useStowlet((s) => s.toggleExpanded);
  const setView = useStowlet((s) => s.setView);
  const renameFolder = useStowlet((s) => s.renameFolder);
  const deleteFolder = useStowlet((s) => s.deleteFolder);
  const setFolderColor = useStowlet((s) => s.setFolderColor);
  const createFolder = useStowlet((s) => s.createFolder);
  const moveToFolder = useStowlet((s) => s.moveToFolder);
  const exportFolder = useStowlet((s) => s.exportFolder);
  const dragging = useStowlet((s) => s.dragging);
  const tier = useStowlet((s) => s.license.tier);
  const requirePro = useStowlet((s) => s.requirePro);
  const bulkBadge = can(tier, 'bulk-export') ? undefined : <ProBadge />;

  const [mode, setMode] = useState<'idle' | 'rename' | 'new-child' | 'color'>('idle');
  const { over: dragOver, handlers: dropHandlers, reset: resetDrop } = useDropTarget();

  const children = childrenOf(folders, folder.id);
  const subtree = descendantIds(folders, folder.id);
  // Folders are shared between sites, but the list below shows this site's chats only, so
  // the number counts those and the others are mentioned separately.
  const filed = items.filter((i) => subtree.has(i.folderId));
  const count = filed.filter((i) => i.vendorId === vendorId).length;
  const elsewhere = filed.length - count;
  const selected = view.kind === 'folder' && view.id === folder.id;

  return (
    <li data-testid={`folder-${folder.id}`} data-folder-name={folder.name}>
      <div
        data-drop-target={dragging ? (dragOver ? 'over' : 'ready') : undefined}
        className={`group flex items-center gap-1 rounded-md px-1.5 py-1.5 text-[13px] ${
          selected ? 'bg-(--g-bg-selected)' : 'hover:bg-(--g-bg-hover)'
        } ${dropTargetClass(dragging !== null, dragOver)}`}
        style={{ paddingLeft: 4 + depth * 12 }}
        {...dropHandlers}
        onDrop={(e) => {
          e.preventDefault();
          resetDrop();
          const key = readDragKey(e);
          if (key) void moveToFolder(key, folder.id);
        }}
      >
        <button
          type="button"
          aria-label={expanded ? 'Collapse' : 'Expand'}
          onClick={() => toggleExpanded(folder.id)}
          className={`rounded p-0.5 text-(--g-fg-muted) hover:text-(--g-fg) ${children.length === 0 ? 'invisible' : ''}`}
        >
          <IconChevron open={expanded} />
        </button>
        <span className="shrink-0" style={{ color: folder.color }}>
          <IconFolder />
        </span>
        {mode === 'rename' ? (
          <InlineInput
            initial={folder.name}
            testId="folder-rename-input"
            onSubmit={(v) => {
              void renameFolder(folder.id, v);
              setMode('idle');
            }}
            onCancel={() => setMode('idle')}
          />
        ) : (
          <button
            type="button"
            data-testid="folder-select"
            onClick={() => setView({ kind: 'folder', id: folder.id })}
            onDoubleClick={() => setMode('rename')}
            className="min-w-0 flex-1 truncate text-left"
            title={folder.name}
          >
            {folder.name}
          </button>
        )}
        {dragOver ? (
          <span className="rounded bg-(--g-accent) px-1.5 py-0.5 text-[11px] font-semibold text-white">
            Drop here
          </span>
        ) : (
          <span className="shrink-0 text-[11px] text-(--g-fg-muted)">
            <span data-testid="folder-count">{count}</span>
            {elsewhere > 0 && (
              <span
                className="ml-1"
                data-testid="folder-count-elsewhere"
                title={`${elsewhere} more in this folder from another chat site. Open that site to see them.`}
              >
                +{elsewhere} elsewhere
              </span>
            )}
          </span>
        )}
        <Menu
          testId="folder-menu"
          trigger={(open) => (
            <button
              type="button"
              aria-label="Folder actions"
              data-testid="folder-menu-button"
              onClick={open}
              className="rounded p-0.5 text-(--g-fg-muted) opacity-0 group-hover:opacity-100 focus:opacity-100 hover:text-(--g-fg)"
            >
              <IconMore />
            </button>
          )}
        >
          {(close) => (
            <>
              <MenuItem
                testId="folder-action-rename"
                onClick={() => {
                  setMode('rename');
                  close();
                }}
              >
                Rename
              </MenuItem>
              <MenuItem
                testId="folder-action-new-child"
                trailing={can(tier, 'subfolders') ? undefined : <ProBadge />}
                onClick={() => {
                  if (requirePro('subfolders')) setMode('new-child');
                  close();
                }}
              >
                New sub-folder
              </MenuItem>
              <MenuItem
                testId="folder-action-color"
                onClick={() => {
                  setMode('color');
                  close();
                }}
              >
                Change colour
              </MenuItem>
              <MenuSeparator />
              <MenuLabel>Export folder</MenuLabel>
              <MenuItem
                testId="folder-export-markdown"
                icon={<IconDownload />}
                trailing={bulkBadge}
                onClick={() => {
                  void exportFolder(folder.id, 'markdown');
                  close();
                }}
              >
                Markdown (.zip)
              </MenuItem>
              <MenuItem
                testId="folder-export-json"
                icon={<IconDownload />}
                trailing={bulkBadge}
                onClick={() => {
                  void exportFolder(folder.id, 'json');
                  close();
                }}
              >
                JSON (.zip)
              </MenuItem>
              <MenuSeparator />
              <MenuItem
                danger
                testId="folder-action-delete"
                onClick={() => {
                  void deleteFolder(folder.id);
                  close();
                }}
              >
                Delete
              </MenuItem>
            </>
          )}
        </Menu>
      </div>

      {mode === 'color' && (
        <div className="ml-6" data-testid="folder-color-picker">
          <ColorPicker
            value={folder.color}
            onChange={(c) => {
              void setFolderColor(folder.id, c);
              setMode('idle');
            }}
          />
        </div>
      )}

      {mode === 'new-child' && (
        <div className="py-1" style={{ paddingLeft: 20 + depth * 12 }}>
          <InlineInput
            placeholder="Sub-folder name"
            testId="subfolder-name-input"
            onSubmit={(v) => {
              void createFolder(v, folder.id);
              setMode('idle');
            }}
            onCancel={() => setMode('idle')}
          />
        </div>
      )}

      {expanded && children.length > 0 && (
        <ul>
          {children.map((child) => (
            <FolderNode key={child.id} folder={child} depth={depth + 1} />
          ))}
        </ul>
      )}
    </li>
  );
}
