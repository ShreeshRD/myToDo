const normalize = value => value.trim().toLowerCase();
const ignore = new Set('this that with from some into make need have about more should would could ideas plan find book call'.split(' '));

export function proposals(lines, projects, model) {
    const words = lines.map(line => new Set(normalize(line).match(/[\p{L}\p{N}]{4,}/gu) || []));
    const counts = new Map();
    function count(topic, line) {
        if (!counts.has(topic)) counts.set(topic, new Set());
        counts.get(topic).add(normalize(line));
    }
    const topics = lines.map((line,i) => {
        if (model) {
            const topic = typeof model[i]?.topic === 'string' ? normalize(model[i].topic).slice(0,80) : '';
            if (topic) count(topic,line);
            return [topic];
        }
        const tokens = [...words[i]].filter(w => !ignore.has(w));
        tokens.forEach(w => count(w,line));
        return tokens;
    });
    return lines.map((line,i) => {
        const topic = topics[i].find(t => counts.get(t)?.size >= 3);
        const category = projects.find(p => model ? p === model[i].category :
            normalize(line).includes(normalize(p))) || 'Miscellaneous';
        const task = model ? model[i].task === true : /^(buy|call|send|book|pay|finish|schedule|order|pick up|email|fix|renew)\b/i.test(line.trim());
        return { category, task, topic: topic && topic[0].toUpperCase() + topic.slice(1) };
    });
}
