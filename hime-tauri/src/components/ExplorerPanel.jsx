import TreeItem from "./TreeItem";

function ExplorerPanel({
  projectRoot,
  fileTree,
  activePath,
  onFileClick,
  onDelete,
  onRename,
  onNewFile,
  onNewFolder,
  onLoadChildren,
  isLoading,
}) {
  return (
    <>
      <div className="sidebar-header">
        <span>PROJECT</span>
        <small title={projectRoot}>{projectRoot.split('/').pop()}</small>
        <div style={{ display: 'flex', gap: '8px' }}>
          <span onClick={() => onNewFile(".")} title="New File" style={{ cursor: 'pointer' }}>📄+</span>
          <span onClick={() => onNewFolder(".")} title="New Folder" style={{ cursor: 'pointer' }}>📁+</span>
        </div>
      </div>
      <div style={{ overflowY: 'auto', flex: 1 }}>
        {isLoading && <div className="panel-loading">Loading project files...</div>}
        {!isLoading && fileTree.length === 0 && <div className="empty-state compact">No files found. Create a file or open another folder.</div>}
        {fileTree.map((item) => (
          <TreeItem
            key={item.path}
            item={item}
            onFileClick={onFileClick}
            activePath={activePath}
            onDelete={onDelete}
            onRename={onRename}
            onNewFile={onNewFile}
            onNewFolder={onNewFolder}
            onLoadChildren={onLoadChildren}
          />
        ))}
      </div>
    </>
  );
}

export default ExplorerPanel;
