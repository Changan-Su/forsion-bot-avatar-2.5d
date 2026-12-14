import { createRenderer, markRaw } from 'vue';

// The web suite runs in Node. Mount the actual views with a small in-memory
// renderer so template refs, conditional branches and unmount hooks all run.
export class Host {
  parent: Host | null = null;
  children: Host[] = [];
  props: Record<string, any> = {};
  constructor(public tag: string, public text = '') { markRaw(this); }
  get content(): string { return this.text + this.children.map(child => child.content).join(''); }
  find(tag: string, label?: string): Host | undefined {
    if (this.tag === tag && (!label || (this.props.alt ?? this.content.trim()) === label)) return this;
    for (const child of this.children) {
      const match = child.find(tag, label);
      if (match) return match;
    }
  }
}

export const renderer = createRenderer<Host, Host>({
  createElement: tag => new Host(tag),
  createText: text => new Host('#text', text),
  createComment: () => new Host('#comment'),
  patchProp(el, key, _, value) { el.props[key] = value; },
  setText(el, text) { el.text = text; },
  setElementText(el, text) { el.children = []; el.text = text; },
  parentNode: el => el.parent,
  nextSibling: el => el.parent?.children[el.parent.children.indexOf(el) + 1] ?? null,
  insert(el, parent, anchor) {
    el.parent = parent;
    parent.children.splice(anchor ? parent.children.indexOf(anchor) : parent.children.length, 0, el);
  },
  remove(el) {
    if (el.parent) el.parent.children.splice(el.parent.children.indexOf(el), 1);
    el.parent = null;
  },
});
