import { useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { formatCents, parseAmountToCents } from './amount';
import { canCancel, canRetry, canStartPayment, type CheckoutStatus } from './checkoutState';
import { SCENARIOS, type Scenario } from './posClient';
import { useCheckout } from './useCheckout';

export const STATUS_TEXT: Record<CheckoutStatus, string> = {
  idle: 'Ready',
  starting: 'Connecting to terminal',
  awaiting_card: 'Waiting for card',
  processing: 'Processing payment',
  approved: 'Payment approved',
  declined: 'Payment declined',
  timed_out: 'Payment timed out',
  canceled: 'Payment canceled',
  disconnected: 'Connection lost',
  error: 'Payment not started',
};

export const STATUS_DETAIL: Partial<Record<CheckoutStatus, string>> = {
  idle: 'Enter an amount and tap Pay.',
  awaiting_card: 'Ask the customer to tap, insert, or swipe their card on the terminal.',
  declined: 'The card was declined. Ask for another card or try again.',
  timed_out: 'The terminal did not respond in time. Try again.',
  disconnected:
    'Lost the terminal before the result arrived, so this payment is not confirmed. Retry cancels it first, then starts a new payment.',
  error: 'Could not reach the payment server. Check the connection and try again.',
};

export const ACTION_FAILED_DETAIL = 'Could not reach the payment server. Try again.';

export function CheckoutScreen() {
  const [amountText, setAmountText] = useState('');
  // Only changed by the dev-only picker. In production builds it stays null, so no header is sent.
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const { state, pay, cancel, retry } = useCheckout();

  const amountCents = parseAmountToCents(amountText);
  const canEditAmount = canStartPayment(state);
  const payEnabled = amountCents !== null && canEditAmount;
  const detail = state.actionFailed ? ACTION_FAILED_DETAIL : STATUS_DETAIL[state.status];

  return (
    // "handled" lets the first tap on a button work while the keyboard is open. It also leaves the
    // keyboard open after the tap, so Pay and Retry close it themselves: the amount is locked while
    // the payment runs, and an open keyboard can hide the lower part of the screen.
    <ScrollView contentContainerStyle={styles.screen} keyboardShouldPersistTaps="handled">
      <Text style={styles.title}>Checkout</Text>

      <Text style={styles.label}>Amount (USD)</Text>
      <TextInput
        testID="amount-input"
        style={[styles.input, !canEditAmount && styles.inputDisabled]}
        value={amountText}
        onChangeText={setAmountText}
        editable={canEditAmount}
        placeholder="0.00"
        keyboardType="decimal-pad"
        accessibilityLabel="Amount in US dollars"
      />

      <Button
        testID="pay-button"
        label={amountCents === null ? 'Pay' : `Pay ${formatCents(amountCents)}`}
        disabled={!payEnabled}
        onPress={() => {
          Keyboard.dismiss();
          if (amountCents !== null) pay(amountCents, scenario);
        }}
      />

      <View style={styles.statusBox}>
        <Text testID="status-text" style={styles.status} accessibilityLiveRegion="polite">
          {STATUS_TEXT[state.status]}
        </Text>
        {detail !== undefined && (
          <Text testID="status-detail" style={styles.detail}>
            {detail}
          </Text>
        )}
      </View>

      {canCancel(state) && (
        <Button testID="cancel-button" label="Cancel payment" variant="secondary" onPress={cancel} />
      )}
      {canRetry(state) && (
        <Button
          testID="retry-button"
          label="Retry"
          onPress={() => {
            Keyboard.dismiss();
            void retry(scenario);
          }}
        />
      )}

      {__DEV__ && <ScenarioPicker selected={scenario} onSelect={setScenario} />}
    </ScrollView>
  );
}

function Button(props: {
  testID: string;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: 'primary' | 'secondary';
}) {
  const disabled = props.disabled ?? false;
  return (
    <Pressable
      testID={props.testID}
      onPress={props.onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      style={({ pressed }) => [
        styles.button,
        props.variant === 'secondary' && styles.buttonSecondary,
        disabled && styles.buttonDisabled,
        pressed && styles.buttonPressed,
      ]}
    >
      <Text style={[styles.buttonText, props.variant === 'secondary' && styles.buttonTextSecondary]}>
        {props.label}
      </Text>
    </Pressable>
  );
}

// Dev-only: picks what the mock terminal does with the next payment (sent as the x-scenario
// header), so manual and Maestro tests get the same result every time.
function ScenarioPicker(props: { selected: Scenario | null; onSelect: (scenario: Scenario | null) => void }) {
  const options: Array<Scenario | null> = [null, ...SCENARIOS];
  return (
    <View testID="scenario-picker" style={styles.picker}>
      <Text style={styles.pickerTitle}>Dev only: terminal scenario</Text>
      {options.map((option) => {
        const name = option ?? 'default';
        const selected = option === props.selected;
        return (
          <Pressable
            key={name}
            testID={`scenario-option-${name}`}
            onPress={() => props.onSelect(option)}
            accessibilityRole="radio"
            accessibilityState={{ checked: selected }}
            style={[styles.option, selected && styles.optionSelected]}
          >
            <Text style={selected ? styles.optionTextSelected : undefined}>
              {option ?? 'server default'}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { padding: 24, paddingTop: 72, gap: 12, backgroundColor: '#fff', flexGrow: 1 },
  title: { fontSize: 28, fontWeight: '700' },
  label: { fontSize: 16, color: '#444' },
  input: { borderWidth: 1, borderColor: '#999', borderRadius: 8, padding: 12, fontSize: 24 },
  inputDisabled: { backgroundColor: '#eee', color: '#777' },
  button: { backgroundColor: '#1f6feb', borderRadius: 8, padding: 14, alignItems: 'center' },
  buttonSecondary: { backgroundColor: '#fff', borderWidth: 1, borderColor: '#1f6feb' },
  buttonDisabled: { opacity: 0.4 },
  buttonPressed: { opacity: 0.7 },
  buttonText: { color: '#fff', fontSize: 18, fontWeight: '600' },
  buttonTextSecondary: { color: '#1f6feb' },
  statusBox: { paddingVertical: 12, gap: 4 },
  status: { fontSize: 22, fontWeight: '600' },
  detail: { fontSize: 15, color: '#444' },
  picker: { marginTop: 24, padding: 12, borderRadius: 8, backgroundColor: '#fff8e1', gap: 6 },
  pickerTitle: { fontWeight: '600', color: '#8a6d00' },
  option: { padding: 8, borderRadius: 6, borderWidth: 1, borderColor: '#d9c27a' },
  optionSelected: { backgroundColor: '#8a6d00', borderColor: '#8a6d00' },
  optionTextSelected: { color: '#fff' },
});
