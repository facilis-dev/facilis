// The Base UI primitives the templates copy into src/components/ui (D-090), re-exported
// under a `Base` prefix so a project's own component keeps its plain name. Re-exporting the
// symbol also carries its type namespace, so `BaseDialog.Popup.Props` resolves.
export { Button as BaseButton } from "@base-ui/react/button";
export { Checkbox as BaseCheckbox } from "@base-ui/react/checkbox";
export { Dialog as BaseDialog } from "@base-ui/react/dialog";
export { Input as BaseInput } from "@base-ui/react/input";
export { Select as BaseSelect } from "@base-ui/react/select";
