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
  activeFile,
  previewMode,
  markdownHtml,
  imageSrc,
}) {
  const editorOptions = {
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
  };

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
        ) : previewMode === 'image' && activeFile ? (
          <div className="preview-pane image-preview"><img src={imageSrc} alt={activeFile.path} /></div>
        ) : previewMode === 'binary' && activeFile ? (
          <div className="preview-pane empty-preview"><h2>Binary file</h2><p>{activeFile.path} is not displayed as text.</p></div>
        ) : previewMode === 'markdown' && activeFile ? (
          <div className="preview-pane markdown-preview" dangerouslySetInnerHTML={{ __html: markdownHtml }} />
        ) : openFiles.length === 0 && welcome ? (
          <div className="welcome-editor-host">
            <Editor
              height="100%"
              theme="hime-darcula"
              onMount={onEditorDidMount}
              options={{ ...editorOptions, readOnly: true }}
            />
            <div className="welcome-overlay">
              <WelcomeScreen {...welcome} />
            </div>
          </div>
        ) : (
          <Editor
            height="100%"
            theme="hime-darcula"
            onMount={onEditorDidMount}
            options={editorOptions}
          />
        )}
      </div>
    </div>
  );
}

export default EditorArea;
