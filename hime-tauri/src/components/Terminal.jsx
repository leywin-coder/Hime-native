import React, { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import "@xterm/xterm/css/xterm.css";

const TerminalComponent = ({ terminalId = 'default', title = 'Terminal', active = true, onClose }) => {
    const terminalRef = useRef(null);

    useEffect(() => {
        if (!active) return;
        const term = new Terminal({
            theme: { background: '#2B2D30', foreground: '#BCBEC4', cursor: '#BCBEC4', selectionBackground: '#2E436E' },
            fontFamily: '"JetBrains Mono", monospace',
            fontSize: 13,
            cursorBlink: true,
        });
        const fitAddon = new FitAddon();
        term.loadAddon(fitAddon);
        term.open(terminalRef.current);
        fitAddon.fit();

        let unlistenPromise;
        if (window.__TAURI_INTERNALS__) {
            invoke("start_terminal", { terminalId })
                .then(() => invoke("resize_terminal", { terminalId, rows: term.rows, cols: term.cols }).catch(console.error))
                .catch(console.error);

            unlistenPromise = listen("terminal-output-v2", (event) => {
                if (event.payload?.terminal_id === terminalId) term.write(event.payload.data);
            });

            term.onData((data) => invoke("write_to_terminal", { terminalId, data }).catch(console.error));

            const resizeObserver = new ResizeObserver(() => {
                fitAddon.fit();
                invoke("resize_terminal", { terminalId, rows: term.rows, cols: term.cols }).catch(console.error);
            });
            resizeObserver.observe(terminalRef.current);

            return () => {
                resizeObserver.disconnect();
                unlistenPromise?.then(f => f && f());
                invoke("stop_terminal", { terminalId }).catch(console.error);
                term.dispose();
            };
        }

        term.write("Terminal mocked for browser environment.\r\n$ ");
        return () => term.dispose();
    }, [terminalId, active]);

    if (!active) return null;
    return (
        <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', backgroundColor: '#2B2D30' }}>
            <div style={{ padding: '5px 15px', fontSize: '11px', borderBottom: '1px solid var(--border-color)', color: 'var(--disabled-text)', display: 'flex', justifyContent: 'space-between' }}>
                <span>{title}</span>
                {onClose && <span onClick={onClose} style={{ cursor: 'pointer' }}>×</span>}
            </div>
            <div ref={terminalRef} style={{ width: '100%', flex: 1, padding: '5px', overflow: 'hidden' }} />
        </div>
    );
};

export default TerminalComponent;
