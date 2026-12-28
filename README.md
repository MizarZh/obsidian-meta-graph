# Meta Graph

Turn links in your Obsidian properties into interactive maps. Choose which relationships to follow, see what depends on a note, and edit the connections directly on the graph.

[Download](https://github.com/MizarZh/obsidian-meta-graph/releases/latest) · [User guide](docs/guide.md) · [What’s new](CHANGELOG.md)

## What needs to happen before launch?

In this example, each task is a note. Its `next` property links to the tasks that follow. **Flowchart** shows where design and engineering can work in parallel and where they meet for sign-off.

![A website project mapped from the brief through design and engineering to launch](docs/images/website-flow.png)

Choose **Stable layered** to keep familiar branches together as the project grows. Hover over a task and press `Space` to keep its neighbors highlighted.

## What else depends on this note?

Switch the same notes to **Network**. Turn on **Forces** and drag *Components* to see which tasks move with it. To follow a chain beyond its immediate neighbors, right-click a note and choose **Trace downstream**.

![Dragging Components in Network pulls nearby project notes along before they settle](docs/images/network-drag.gif)

## Try it in your vault

1. [Install and enable Meta Graph](docs/guide.md#installation) in Obsidian and run **Create graph** from the command palette.
2. Add a property you already use, such as `next`, `prerequisite`, or `related`, in the connection panel.
3. Choose **Network** to explore or **Flowchart** to follow a sequence. Double-click a node to open its note.

To add a relationship, select the active field and hold `Ctrl` or `Cmd` while dragging from one note to another. Meta Graph writes the link to the note’s properties.

[Relationship examples](docs/guide.md#relationship-fields) · [Export a chart](docs/guide.md#export-a-chart) · [Development](docs/development.md) · [License](LICENSE)
