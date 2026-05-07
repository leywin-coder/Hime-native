import { memo, useEffect, useRef } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import "@xterm/xterm/css/xterm.css";

const TerminalComponent = ({ terminalId = 'default', title = 'Terminal', active = true, onClose, onTerminalOutput, onTerminalInput }) => {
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

        let pendingOutput = '';
        let outputFrame = null;
        const flushOutput = () => {
            outputFrame = null;
            const data = pendingOutput;
            pendingOutput = '';
            if (!data) return;
            term.write(data);
            onTerminalOutput?.(terminalId, data);
        };
        const enqueueOutput = (data) => {
            pendingOutput += data;
            if (outputFrame === null) {
                outputFrame = window.requestAnimationFrame(flushOutput);
            }
        };

        let unlistenPromise;
        if (window.__TAURI_INTERNALS__) {
            invoke("start_terminal", { terminalId })
                .then(() => invoke("resize_terminal", { terminalId, rows: term.rows, cols: term.cols }).catch(console.error))
                .catch(console.error);

            unlistenPromise = listen("terminal-output-v2", (event) => {
                if (event.payload?.terminal_id === terminalId) {
                    const data = event.payload.data || '';
                    enqueueOutput(data);
                }
            });

            term.onData((data) => {
                onTerminalInput?.(terminalId, data);
                invoke("write_to_terminal", { terminalId, data }).catch(console.error);
            });

            let resizeFrame = null;
            const resizeObserver = new ResizeObserver(() => {
                if (resizeFrame !== null) return;
                resizeFrame = window.requestAnimationFrame(() => {
                    resizeFrame = null;
                    fitAddon.fit();
                    invoke("resize_terminal", { terminalId, rows: term.rows, cols: term.cols }).catch(console.error);
                });
            });
            resizeObserver.observe(terminalRef.current);

            return () => {
                if (outputFrame !== null) window.cancelAnimationFrame(outputFrame);
                flushOutput();
                if (resizeFrame !== null) window.cancelAnimationFrame(resizeFrame);
                resizeObserver.disconnect();
                unlistenPromise?.then(f => f && f());
                invoke("stop_terminal", { terminalId }).catch(console.error);
                term.dispose();
            };
        }

        const mockOutput = "Terminal mocked for browser environment.\r\n$ ";
        term.write(mockOutput);
        onTerminalOutput?.(terminalId, mockOutput);
        return () => term.dispose();
    }, [terminalId, active, onTerminalInput, onTerminalOutput]);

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

export default memo(TerminalComponent);
