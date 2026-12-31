/** The few runtime exports of the obsidian package that the plugin's logic uses, for tests in Node. */

export class TFile {
	extension: string;
	basename: string;
	constructor(
		public path: string,
		public stat: { size: number } = { size: 0 },
	) {
		const name = path.split('/').pop() ?? path;
		const dot = name.lastIndexOf('.');
		this.extension = dot === -1 ? '' : name.slice(dot + 1);
		this.basename = dot === -1 ? name : name.slice(0, dot);
	}
}

type Change = (value: unknown) => unknown;

/** A toggle, text area or button that remembers what the plugin set. */
export class FakeControl {
	value: unknown;
	text = '';
	disabled = false;
	/** What a change or a click runs. */
	run: Change = () => undefined;
	setValue(value: unknown): this {
		this.value = value;
		return this;
	}
	setButtonText(text: string): this {
		this.text = text;
		return this;
	}
	setDisabled(disabled: boolean): this {
		this.disabled = disabled;
		return this;
	}
	onChange(run: Change): this {
		this.run = run;
		return this;
	}
	onClick(run: Change): this {
		return this.onChange(run);
	}
}

/** A container that lists the settings added to it. */
export class FakeContainer {
	settings: Setting[] = [];
	empty(): void {
		this.settings = [];
	}
}

export class Setting {
	name = '';
	desc = '';
	heading = false;
	control: FakeControl | null = null;
	constructor(container: FakeContainer) {
		container.settings.push(this);
	}
	setName(name: string): this {
		this.name = name;
		return this;
	}
	setDesc(desc: string): this {
		this.desc = desc;
		return this;
	}
	setHeading(): this {
		this.heading = true;
		return this;
	}
	addToggle(build: (control: FakeControl) => unknown): this {
		this.control = new FakeControl();
		build(this.control);
		return this;
	}
	addTextArea(build: (control: FakeControl) => unknown): this {
		return this.addToggle(build);
	}
	addButton(build: (control: FakeControl) => unknown): this {
		return this.addToggle(build);
	}
}

export class PluginSettingTab {
	containerEl = new FakeContainer();
	constructor(
		public app: unknown,
		public plugin: unknown,
	) {}
}
