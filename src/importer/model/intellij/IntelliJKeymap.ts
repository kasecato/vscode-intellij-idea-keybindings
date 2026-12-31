export interface IntelliJKeymap {
    actionId: string;
    first: string;
    second?: string;
    /**
     * True when the action was explicitly written without any keyboard shortcut
     * in the keymap XML (e.g. `<action id="QuickChangeScheme" />`), meaning the
     * user removed its shortcut. `first` is empty in that case.
     */
    removed?: boolean;
}
