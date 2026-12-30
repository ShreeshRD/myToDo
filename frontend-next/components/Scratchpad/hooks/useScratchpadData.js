import { useState, useRef, useEffect } from 'react';
import { approveIdeas, getScratchpad, saveScratchpad } from '../../../service';

export const blank = () => ({ id: crypto.randomUUID(), type: 'p', content: '', children: [], checked: false, isOpen: true });

export function useScratchpadData() {
    const [pages, setPages] = useState(null);
    const [status, setStatus] = useState('Loading…');
    const saved = useRef(null);
    const pending = useRef(null);
    const busy = useRef(false);

    useEffect(() => {
        let cancelled = false;
        getScratchpad().then(({ content }) => {
            if (cancelled) return;
            const data = JSON.parse(content);
            if (!Array.isArray(data) || !data.length || data.some(p => !Array.isArray(p.blocks))) throw Error();
            saved.current = content;
            setPages(data.map(p => p.blocks.length ? p : { ...p, blocks: [blank()] }));
            setStatus('Saved');
        }).catch(() => { if (!cancelled) setStatus('Cannot load Scratchpad. No changes saved.'); });
        return () => { cancelled = true; };
    }, []);

    async function flush() {
        if (busy.current) return;
        busy.current = true;
        try {
            while (pending.current !== null) {
                const content = pending.current;
                const result = await saveScratchpad(content, saved.current);
                if (result.content !== content) throw Error();
                saved.current = content;
                if (pending.current === content) pending.current = null;
            }
            setStatus('Saved');
        } catch (error) {
            setStatus(error.response?.status === 409 ? 'Conflict — copy edits before reloading' : 'Unsaved — retry');
        } finally {
            busy.current = false;
        }
    }

    useEffect(() => {
        if (!pages) return;
        const content = JSON.stringify(pages);
        if (content === saved.current && !busy.current) {
            pending.current = null;
            setStatus('Saved');
            return;
        }
        pending.current = content;
        setStatus('Saving…');
        const timer = setTimeout(flush, 300);
        return () => clearTimeout(timer);
    }, [pages]);

    useEffect(() => {
        function warn(event) {
            if (pending.current !== null) {
                event.preventDefault();
                event.returnValue = '';
            }
        }
        window.addEventListener('beforeunload', warn);
        return () => {
            window.removeEventListener('beforeunload', warn);
            if (pending.current !== null) flush();
        };
    }, []);
    async function approve(choices) {
        if (busy.current || pending.current !== null || saved.current !== JSON.stringify(pages)) throw Error();
        busy.current = true;
        setStatus('Moving…');
        try {
            const { content } = await approveIdeas(saved.current, choices);
            saved.current = content;
            setPages(JSON.parse(content));
            setStatus('Saved');
        } catch (error) {
            setStatus('Reload to verify changes');
            throw error;
        } finally {
            busy.current = false;
        }
    }
    return { pages, setPages, status, flush, approve };
}
