import { defineComponent, h, inject, provide, watchEffect, type InjectionKey, type PropType, type Slots } from 'vue';
import { checkLayout, type Layout } from '@scope/board-core';

const KEY: InjectionKey<{ layout: Layout; parts: Slots }> = Symbol('layout');

/** Puts the parts of a screen in their places. `layout` says which part goes in which <BoardSlot>; the parts are this component's named slots. */
export const BoardHost = defineComponent({
  name: 'BoardHost',
  props: {
    layout: { type: Object as PropType<Layout>, required: true },
    /** The names of all the parts, to hear of a name in `layout` that is none. A slot that is switched off with v-if can't be seen from here. */
    parts: Array as PropType<readonly string[]>,
  },
  setup(props, { slots }) {
    watchEffect(() => {
      const wrong = checkLayout(props.layout, props.parts ?? Object.values(props.layout).flat());
      if (wrong.length) throw new Error(`Layout: ${wrong.join('; ')}`);
    });
    // Read through props, so a new layout reaches the slots.
    provide(KEY, {
      get layout() {
        return props.layout;
      },
      parts: slots,
    });
    return () => slots.default?.();
  },
});

/** One place of the layout, with its parts in order. */
export const BoardSlot = defineComponent({
  name: 'BoardSlot',
  props: { name: { type: String, required: true } },
  setup(props) {
    const host = inject(KEY, null);
    if (!host) throw new Error('No layout here: put the <BoardSlot> inside a <BoardHost>');
    return () => (host.layout[props.name] ?? []).map((part) => h(Part, { key: part, draw: host.parts[part] }));
  },
});

const Part = (props: { draw?: () => unknown }) => props.draw?.();
Part.props = ['draw'];
