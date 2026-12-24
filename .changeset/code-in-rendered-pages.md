---
'ai-props': minor
---

A tag in the code of a component's children, or in its props, stays text, also if its renderer returns it twice, cut, in another order or without the backticks. A renderer that builds or decodes a tag itself, such as from `&lt;Hero />`, is not covered.

- The tags in the code of a second copy of the children were rendered. The real tags in the children are rendered as before, also if the renderer turns Markdown into HTML with escaped code.
- `\<Hero />` in the children of a component stays text, as it does outside of them.
- A tag in a list or an object in a prop stays text, and so does one in a prop that the renderer trims.
- **Breaking:** a tag in a prop that is not in the page stays text too: in the props that you pass to `renderMDXWithProps()`, `streamMDXWithProps()` or a compiled page, also if a model generated them. It was rendered. Only the prop `children` is content, whether you pass it or a model generated it, and its tags are rendered. So do not pass the text of a stranger as `children`, and give a model no schema with `children`.
- **Breaking:** a renderer that returns a tag of its own, such as `<Icon />`, gets it as text if its children have `<Icon` in code, or a prop has it in a text. It could be that code. Return the output of the component instead of its tag.
- **Breaking:** if a component is named in the code of the children or in a prop, its real tag in the children stays text when the renderer changes the properties. If it is named in a prop, also when the renderer changes the content in more than simple Markdown, such as a link.
- A page with thousands of props that hold tags is rendered in linear time.
- A key of the frontmatter with the character U+E000 in its name is filled in.
- As in MDX, only a list that starts with the number 1 can start directly below a paragraph, also in a list or a quote. In the line ` - 2. ``` ` there, the backticks start no fence.
- As in MDX, a list can start with any number directly below a heading, a `---`, a quote or a tag on its own line. In ` 2. ``` ` there, the backticks start a fence. A tag in it was rendered.
