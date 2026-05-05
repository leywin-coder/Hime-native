import Editor, { DiffEditor } from "@monaco-editor/react";
import { getIconFromExtension } from "../utils/language";
import WelcomeScreen from "./WelcomeScreen";

function EditorArea({
  isDragOver,
  openFiles,
  activeTabIndex,
  showGitDiffEditor,
  gitOriginal,
  gitModified,
  gitDiffText,
  onFileDrop,
  onDragOverChange,
  onTabClick,
  onCloseTab,
  onEditorDidMount,
  welcome,
}) {
  return (
    <div
      className={`editor-area ${isDragOver ? 'drag-over' : ''}`}
      onDrop={(e) => {
        e.preventDefault();
        onDragOverChange(false);
        const path = e.dataTransfer.getData('text/plain');
        if (path) onFileDrop(path);
      }}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        onDragOverChange(true);
      }}
      onDragLeave={() => onDragOverChange(false)}
      onDragEnd={() => onDragOverChange(false)}
    >
      <div className="tab-bar">
        {openFiles.map((file, index) => (
          <div
            key={file.path}
            className={`tab ${index === activeTabIndex ? 'active' : ''}`}
            onClick={() => onTabClick(index)}
          >
            <span className="tab-name">{getIconFromExtension(file.path)} {file.path.split('/').pop()}</span>
            {file.isDirty && <span className="dirty-dot">●</span>}
            <span className="close-btn" onClick={(e) => { e.stopPropagation(); onCloseTab(index); }}>×</span>
          </div>
        ))}
        {openFiles.length === 0 && (
          <div style={{ padding: '8px 15px', fontSize: '12px', color: 'var(--disabled-text)' }}>
            No files open
          </div>
        )}
      </div>
      <div style={{ flex: 1, minHeight: 0 }}>
        {showGitDiffEditor ? (
          <DiffEditor
            height="100%"
            theme="hime-darcula"
            original={gitOriginal}
            modified={gitModified || gitDiffText}
            language="diff"
            options={{ readOnly: true, automaticLayout: true }}
          />
        ) : openFiles.length === 0 && welcome ? (
          <WelcomeScreen {...welcome} />
        ) : (
          <Editor
            height="100%"
            theme="hime-darcula"
            onMount={onEditorDidMount}
            options={{
              minimap: { enabled: false },
              fontSize: 14,
              fontFamily: '"JetBrains Mono", monospace',
              backgroundColor: '#2B2D30',
              automaticLayout: true,
              padding: { top: 10 },
              scrollbar: {
                vertical: 'visible',
                horizontal: 'visible',
                useShadows: false,
                verticalHasArrows: false,
                horizontalHasArrows: false,
                verticalScrollbarSize: 10,
                horizontalScrollbarSize: 10,
              },
            }}
          />
        )}
      </div>
    </div>
  );
}

export default EditorArea;
