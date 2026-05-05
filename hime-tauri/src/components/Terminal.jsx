import React, { useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import "@xterm/xterm/css/xterm.css";

const TerminalComponent = () => {
    const terminalRef = useRef(null);
    const xtermRef = useRef(null);

    useEffect(() => {
        // 1. Initialize xterm.js
        const term = new Terminal({
            theme: {
                background: '#2B2D30',
                foreground: '#BCBEC4',
                cursor: '#BCBEC4',
                selectionBackground: '#2E436E',
            },
            fontFamily: '"JetBrains Mono", monospace',
            fontSize: 13,
            cursorBlink: true,
        });
        
        const fitAddon = new FitAddon();
        term.loadAddon(fitAddon);
        term.open(terminalRef.current);
        fitAddon.fit();
        
        xtermRef.current = term;

        // 2. Start the Rust PTY
        let unlistenPromise;
        if (window.__TAURI_INTERNALS__) {
            invoke("start_terminal")
                .then(() => {
                    // Only after terminal starts, we can resize it
                    const { rows, cols } = term;
                    invoke("resize_terminal", { rows, cols }).catch(console.error);
                })
                .catch(console.error);

            // 3. Listen for output from Rust
            unlistenPromise = listen("terminal-output", (event) => {
                term.write(event.payload);
            });

            // 4. Send input from JS to Rust
            term.onData((data) => {
                invoke("write_to_terminal", { data }).catch(console.error);
            });

            // 5. Handle resizing
            const resizeObserver = new ResizeObserver(() => {
                fitAddon.fit();
                invoke("resize_terminal", { rows: term.rows, cols: term.cols })
                    .catch(err => console.error("Failed to resize terminal:", err));
            });
            resizeObserver.observe(terminalRef.current);

            return () => {
                resizeObserver.disconnect();
                if (unlistenPromise) {
                    unlistenPromise.then(f => f && f());
                }
                invoke("stop_terminal").catch(console.error);
                term.dispose();
            };
        } else {
            term.write("Terminal mocked for browser environment.\r\n$ ");
        }

        // Cleanup
        return () => {
            term.dispose();
        };
    }, []);

    return (
        <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', backgroundColor: '#2B2D30' }}>
            <div style={{ padding: '5px 15px', fontSize: '11px', borderBottom: '1px solid var(--border-color)', color: 'var(--disabled-text)', display: 'flex', justifyContent: 'space-between' }}>
                <span>TERMINAL</span>
                <span style={{ cursor: 'pointer' }}>×</span>
            </div>
            <div ref={terminalRef} style={{ width: '100%', flex: 1, padding: '5px', overflow: 'hidden' }} />
        </div>
    );
};

export default TerminalComponent;
