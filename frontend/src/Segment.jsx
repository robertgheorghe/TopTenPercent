import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export default function Segment({ label, value, choices, onChange }) {
  return (
    <ToggleGroup
      spacing={1}
      value={[value]}
      aria-label={label}
      onValueChange={(values) => {
        if (values.length) onChange(values[0]);
      }}
    >
      {choices.map(([id, child]) => (
        <ToggleGroupItem key={id} value={id}>
          {child}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
