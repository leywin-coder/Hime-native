import { useState } from "react";
import { getIconFromExtension } from "../utils/language";

const TreeItem = ({ item, onFileClick, activePath, onDelete, onRename, onNewFile, onNewFolder, onLoadChildren }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const isDirectory = item.type === "directory";

  const handleClick = (event) => {
    event.preventDefault();
    if (isDirectory) {
      if (!isOpen && !item.children && onLoadChildren) onLoadChildren(item.path);
      setIsOpen(!isOpen);
    } else {
      onFileClick(item.path);
    }
  };

  const handleDragStart = (e) => {
    if (item.type === 'file') {
      e.dataTransfer.setData('text/plain', item.path);
      e.dataTransfer.effectAllowed = 'copy';
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  return (
    <div 
      draggable={item.type === 'file'}
      onDragStart={handleDragStart}
      style={{ marginLeft: "10px" }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div 
        onClick={handleClick}
        onMouseDown={(event) => event.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const path = e.dataTransfer.getData('text/plain');
          if (path) onFileClick(path);
        }}
        onDragOver={handleDragOver}
        style={{
          padding: "4px 8px",
          fontSize: "12px",
          color: "var(--text-color)",
          cursor: "pointer",
          backgroundColor: activePath === item.path ? "var(--sidebar-hover)" : "transparent",
          display: "flex",
          alignItems: "center",
          userSelect: "none",
          whiteSpace: "nowrap",
          overflow: "hidden",
        }}
      >
        <span style={{ marginRight: "6px", width: "14px", display: "inline-block" }}>
          {isDirectory ? (isOpen ? "▼" : "▶") : ""}
        </span>
        <span style={{ marginRight: "6px" }}>
          {isDirectory ? "📁" : getIconFromExtension(item.path)}
        </span>
        <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>{item.name}</span>
        
        {isHovered && (
          <div style={{ display: 'flex', gap: '4px', opacity: 0.7 }}>
            {isDirectory && (
              <>
                <span onClick={(e) => { e.stopPropagation(); onNewFile(item.path); }} title="New File" style={{ fontSize: '10px' }}>📄+</span>
                <span onClick={(e) => { e.stopPropagation(); onNewFolder(item.path); }} title="New Folder" style={{ fontSize: '10px' }}>📁+</span>
              </>
            )}
            <span onClick={(e) => { e.stopPropagation(); onRename(item.path); }} title="Rename" style={{ fontSize: '10px' }}>✏️</span>
            <span onClick={(e) => { e.stopPropagation(); onDelete(item.path); }} title="Delete" style={{ fontSize: '10px' }}>🗑️</span>
          </div>
        )}
      </div>
      {isDirectory && isOpen && item.children && (
        <div>
          {item.children.map((child) => (
            <TreeItem 
              key={child.path} 
              item={child} 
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
      )}
    </div>
  );
};


export default TreeItem;
