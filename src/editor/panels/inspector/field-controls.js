import { CreateElement } from "../../ui/dom-utils.js";

export function CreateFieldError(fieldId) {
    const error = CreateElement("span", "inspector-field-error");
    error.dataset.errorFor = fieldId;
    error.setAttribute("aria-live", "polite");
    return error;
}

function CreateLabeledControl(container, labelText, fieldId, control) {
    const label = CreateElement("label", "inspector-field");
    const caption = CreateElement("span", "inspector-field-label");
    caption.textContent = labelText;
    label.append(caption, control, CreateFieldError(fieldId));
    container.append(label);
    return control;
}

export function CreateField(
    container,
    labelText,
    fieldId,
    value,
    type = "number",
) {
    const input = document.createElement("input");
    input.type = type;
    input.dataset.inspectorField = fieldId;
    if (type === "number") {
        input.step = "any";
        input.value = String(value);
    } else if (type === "text") {
        input.value = value;
    }

    return CreateLabeledControl(container, labelText, fieldId, input);
}

export function CreateTextAreaField(container, labelText, fieldId, value) {
    const input = document.createElement("textarea");
    input.dataset.inspectorField = fieldId;
    input.value = value;
    return CreateLabeledControl(container, labelText, fieldId, input);
}

export function CreateSelect(container, labelText, fieldId, value, options) {
    const select = document.createElement("select");
    select.dataset.inspectorField = fieldId;
    for (const [optionValue, optionLabel] of options) {
        const option = document.createElement("option");
        option.value = optionValue;
        option.textContent = optionLabel;
        select.append(option);
    }
    select.value = value;

    return CreateLabeledControl(container, labelText, fieldId, select);
}

export function CreateCheckbox(container, labelText, fieldId, checked) {
    const label = CreateElement("label", "inspector-checkbox");
    const input = document.createElement("input");
    input.type = "checkbox";
    input.checked = checked;
    input.dataset.inspectorField = fieldId;
    const caption = document.createElement("span");
    caption.textContent = labelText;
    label.append(input, caption, CreateFieldError(fieldId));
    container.append(label);
    return input;
}

export function CreateVectorFields(
    container,
    title,
    values,
    fieldName,
    formatValue = (value) => value,
    scrubStep = null,
) {
    // values is a plain array of three numbers.
    const group = CreateElement("fieldset", "inspector-vector");
    const legend = document.createElement("legend");
    legend.textContent = title;
    group.append(legend);

    for (let axis = 0; axis < 3; axis += 1) {
        const input = CreateField(
            group,
            ["X", "Y", "Z"][axis],
            `${fieldName}.${axis}`,
            formatValue(values[axis]),
        );
        if (scrubStep !== null) {
            input.dataset.inspectorScrubStep = String(scrubStep);
        }
    }

    container.append(group);
}

export function CreateReadOnlyField(container, labelText, value) {
    const row = CreateElement("div", "inspector-readonly-field");
    const label = CreateElement("span", "inspector-field-label");
    label.textContent = labelText;
    const output = document.createElement("output");
    output.textContent = value;
    row.append(label, output);
    container.append(row);
}

export function CreateConditionalGroup(
    container,
    fieldId,
    expectedValue,
) {
    const group = CreateElement("div", "inspector-projection-fields");
    group.dataset.inspectorConditionField = fieldId;
    group.dataset.inspectorConditionValue = expectedValue;
    container.append(group);
    return group;
}
