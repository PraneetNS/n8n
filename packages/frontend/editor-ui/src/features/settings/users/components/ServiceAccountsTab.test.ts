import { defineComponent } from 'vue';
import { createTestingPinia } from '@pinia/testing';
import { screen, waitFor } from '@testing-library/vue';
import userEvent from '@testing-library/user-event';
import type { ServiceAccountResponse } from '@n8n/api-types';
import { createComponentRenderer } from '@/__tests__/render';
import ServiceAccountsTab from '@/features/settings/users/components/ServiceAccountsTab.vue';

const api = vi.hoisted(() => ({
	getServiceAccounts: vi.fn(),
	disableServiceAccount: vi.fn(),
	enableServiceAccount: vi.fn(),
	deleteServiceAccount: vi.fn(),
	createServiceAccount: vi.fn(),
	createServiceAccountCredential: vi.fn(),
}));
vi.mock('@n8n/rest-api-client', async (importOriginal) => ({
	...(await importOriginal<object>()),
	...api,
}));

const router = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('vue-router', async (importOriginal) => ({
	...(await importOriginal<typeof import('vue-router')>()),
	useRouter: () => router,
}));

const toast = vi.hoisted(() => ({ showToast: vi.fn(), showError: vi.fn() }));
vi.mock('@n8n/composables/useToast', () => ({ useToast: () => toast }));

// The search waits for the user to stop typing. The tests do not wait.
vi.mock('@n8n/composables/useDebounce', () => ({ getDebounceTime: () => 0 }));

// The table has its own tests. This stub renders the names and lets a test pick an action.
vi.mock('@/features/settings/users/components/ServiceAccountsTable.vue', () => ({
	default: defineComponent({
		props: { items: { type: Array, required: true } },
		emits: ['action', 'update:options'],
		template: `
			<ul data-test-id="service-accounts-table">
				<li v-for="item in items" :key="item.id">
					{{ item.name }}
					<button :data-test-id="'open-' + item.id" @click="$emit('action', item, 'open')" />
					<button :data-test-id="'disable-' + item.id" @click="$emit('action', item, 'disable')" />
					<button :data-test-id="'enable-' + item.id" @click="$emit('action', item, 'enable')" />
					<button :data-test-id="'delete-' + item.id" @click="$emit('action', item, 'delete')" />
				</li>
			</ul>
		`,
	}),
}));

// N8nAlertDialog teleports out of the tree, so replace it with an inline pass-through.
vi.mock('@n8n/design-system', async () => {
	const actual = await vi.importActual<typeof import('@n8n/design-system')>('@n8n/design-system');
	const N8nAlertDialog = {
		name: 'N8nAlertDialog',
		props: { open: Boolean, title: String, description: String, actionLabel: String },
		emits: ['action', 'cancel', 'update:open'],
		template: `
			<div v-if="open" role="alertdialog">
				<h2>{{ title }}</h2>
				<p>{{ description }}</p>
				<button data-test-id="confirm-action" @click="$emit('action')">{{ actionLabel }}</button>
				<button data-test-id="confirm-cancel" @click="$emit('cancel')" />
			</div>
		`,
	};
	return { ...actual, N8nAlertDialog };
});

const account = (overrides: Partial<ServiceAccountResponse> = {}): ServiceAccountResponse => ({
	id: 'sa-1',
	name: 'Deploy bot',
	description: null,
	role: 'global:member',
	clientId: 'client-1',
	disabled: false,
	lastUsedAt: null,
	createdAt: '2026-01-01T00:00:00.000Z',
	createdBy: null,
	...overrides,
});

const renderComponent = createComponentRenderer(ServiceAccountsTab, {
	pinia: createTestingPinia(),
});

describe('ServiceAccountsTab', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		api.getServiceAccounts.mockResolvedValue({ items: [account()], count: 1 });
	});

	it('loads the first page and lists the accounts', async () => {
		renderComponent();

		expect(await screen.findByText('Deploy bot')).toBeInTheDocument();
		expect(api.getServiceAccounts).toHaveBeenCalledWith(expect.anything(), {
			skip: 0,
			take: 10,
			search: undefined,
		});
	});

	it('shows the empty state when there is no service account', async () => {
		api.getServiceAccounts.mockResolvedValue({ items: [], count: 0 });

		renderComponent();

		expect(await screen.findByText('No service accounts yet')).toBeInTheDocument();
		expect(screen.queryByTestId('service-accounts-search')).not.toBeInTheDocument();
	});

	it('opens the create dialog from the empty state', async () => {
		api.getServiceAccounts.mockResolvedValue({ items: [], count: 0 });
		renderComponent();

		await userEvent.click(await screen.findByRole('button', { name: 'Create service account' }));

		expect(await screen.findByTestId('create-service-account-dialog')).toBeInTheDocument();
	});

	it('searches by name through the API, and says when nothing matches', async () => {
		renderComponent();
		await screen.findByText('Deploy bot');
		api.getServiceAccounts.mockResolvedValue({ items: [], count: 0 });

		await userEvent.type(screen.getByPlaceholderText('Search by name…'), 'missing');

		await waitFor(() =>
			expect(api.getServiceAccounts).toHaveBeenLastCalledWith(expect.anything(), {
				skip: 0,
				take: 10,
				search: 'missing',
			}),
		);
		expect(await screen.findByText('No service accounts match your search.')).toBeInTheDocument();
		expect(screen.queryByText('No service accounts yet')).not.toBeInTheDocument();
	});

	it('shows the result of the newest search when an older one answers last', async () => {
		renderComponent();
		await screen.findByText('Deploy bot');
		let answerOlder: (value: unknown) => void = () => {};
		api.getServiceAccounts
			.mockImplementationOnce(async () => await new Promise((resolve) => (answerOlder = resolve)))
			.mockResolvedValueOnce({ items: [account({ id: 'sa-2', name: 'Report bot' })], count: 1 });
		const input = screen.getByPlaceholderText('Search by name…');

		await userEvent.type(input, 'd');
		await waitFor(() => expect(api.getServiceAccounts).toHaveBeenCalledTimes(2));
		await userEvent.type(input, 'r');
		expect(await screen.findByText('Report bot')).toBeInTheDocument();

		// The older search answers last. Its result must not replace the newer one.
		answerOlder({ items: [account({ id: 'sa-3', name: 'Old result' })], count: 1 });
		await new Promise((resolve) => setTimeout(resolve, 0));

		expect(screen.getByText('Report bot')).toBeInTheDocument();
		expect(screen.queryByText('Old result')).not.toBeInTheDocument();
	});

	it('reports the count of all accounts for the heading, not the count of a search', async () => {
		api.getServiceAccounts.mockResolvedValue({ items: [account()], count: 7 });
		const { emitted } = renderComponent();
		await waitFor(() => expect(emitted().count).toEqual([[7]]));
		api.getServiceAccounts.mockResolvedValue({ items: [], count: 0 });

		await userEvent.type(screen.getByPlaceholderText('Search by name…'), 'x');

		await waitFor(() => expect(api.getServiceAccounts).toHaveBeenCalledTimes(2));
		expect(emitted().count).toEqual([[7]]);
	});

	it('disables an account after a confirmation', async () => {
		renderComponent();
		await userEvent.click(await screen.findByTestId('disable-sa-1'));

		expect(screen.getByText('Disable Deploy bot?')).toBeInTheDocument();
		expect(api.disableServiceAccount).not.toHaveBeenCalled();
		await userEvent.click(screen.getByTestId('confirm-action'));

		await waitFor(() =>
			expect(api.disableServiceAccount).toHaveBeenCalledWith(expect.anything(), 'sa-1'),
		);
		expect(toast.showToast).toHaveBeenCalledWith(
			expect.objectContaining({ title: 'Service account disabled' }),
		);
		expect(api.getServiceAccounts).toHaveBeenCalledTimes(2);
	});

	it('deletes an account after a confirmation, and not after a cancel', async () => {
		renderComponent();
		await userEvent.click(await screen.findByTestId('delete-sa-1'));
		await userEvent.click(screen.getByTestId('confirm-cancel'));
		expect(api.deleteServiceAccount).not.toHaveBeenCalled();

		await userEvent.click(screen.getByTestId('delete-sa-1'));
		expect(screen.getByText('Delete Deploy bot?')).toBeInTheDocument();
		await userEvent.click(screen.getByTestId('confirm-action'));

		await waitFor(() =>
			expect(api.deleteServiceAccount).toHaveBeenCalledWith(expect.anything(), 'sa-1'),
		);
		expect(toast.showToast).toHaveBeenCalledWith(
			expect.objectContaining({ title: 'Deploy bot deleted' }),
		);
	});

	it('opens the page of an account', async () => {
		renderComponent();

		await userEvent.click(await screen.findByTestId('open-sa-1'));

		expect(router.push).toHaveBeenCalledWith({
			name: 'ServiceAccountSettings',
			params: { serviceAccountId: 'sa-1' },
		});
	});

	it('enables an account without a confirmation', async () => {
		renderComponent();

		await userEvent.click(await screen.findByTestId('enable-sa-1'));

		await waitFor(() =>
			expect(api.enableServiceAccount).toHaveBeenCalledWith(expect.anything(), 'sa-1'),
		);
		expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
	});

	it('shows an error and no empty state when the list cannot load', async () => {
		api.getServiceAccounts.mockRejectedValue(new Error('network'));

		renderComponent();

		await waitFor(() =>
			expect(toast.showError).toHaveBeenCalledWith(
				expect.any(Error),
				'Couldn’t load the service accounts',
			),
		);
		expect(screen.queryByText('No service accounts yet')).not.toBeInTheDocument();
	});
});
