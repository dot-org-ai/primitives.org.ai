---
'ai-props': minor
---

Code in the children or props of a component is not rendered as a tag, whatever its renderer returns.

- A renderer can return its children twice, in another order, or without the backticks. The tags in their code stay text. The tags of the second copy were rendered.
- `\<Hero />` in the children of a component stays text, as it does outside of them.
- A tag in a list or an object in a prop stays text, and so does one in a prop that the renderer trims.
- **Breaking:** a renderer that returns a tag of its own, such as `<Icon />`, gets it as text if its children have `<Icon` in code, or a prop of it has it in a text. It could be that code. Return the output of the component instead of its tag.
- A page with thousands of props that hold tags is rendered in linear time.
- A key of the frontmatter with the character U+E000 in its name is filled in.
- As in MDX, only a list that starts with the number 1 can start directly below a paragraph, also inside another list or a quote. In the line ` - 2. ``` ` there, the backticks start no fence.
- As in MDX, a list can start with any number directly below a heading, a `---`, a quote or a tag on its own line. In ` 2. ``` ` there, the backticks start a fence. A tag in it was rendered.
