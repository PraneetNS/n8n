<script lang="ts" setup>
import { computed, onMounted, ref } from 'vue';
import { useDebounceFn } from '@vueuse/core';
import type { ServiceAccountListResponse, ServiceAccountResponse } from '@n8n/api-types';
import { getDebounceTime } from '@n8n/composables/useDebounce';
import { useLatestFetch } from '@n8n/composables/useLatestFetch';
import { useToast } from '@n8n/composables/useToast';
import {
	N8nAlertDialog,
	N8nButton,
	N8nEmptyState,
	N8nIcon,
	N8nInput,
	N8nText,
} from '@n8n/design-system';
import type { TableOptions } from '@n8n/design-system/legacy';
import { DEBOUNCE_TIME } from '@n8n/frontend-constants/durations';
import { VIEWS } from '@n8n/frontend-constants/views';
import { useI18n } from '@n8n/i18n';
import { useRouter } from 'vue-router';
import {
	deleteServiceAccount,
	disableServiceAccount,
	enableServiceAccount,
	getServiceAccounts,
} from '@n8n/rest-api-client';
import { useRolesStore } from '@n8n/stores/roles.store';
import { useRootStore } from '@n8n/stores/useRootStore';
import { SERVICE_ACCOUNT_ROUTE_PARAM } from '@/features/settings/users/users.constants';
import CreateServiceAccountDialog from '@/features/settings/users/components/CreateServiceAccountDialog.vue';
import ServiceAccountsTable from '@/features/settings/users/components/ServiceAccountsTable.vue';
import type { ServiceAccountAction } from '@/features/settings/users/users.types';

const emit = defineEmits<{
	/** The number of service accounts, for the heading of the page. */
	count: [count: number];
}>();

const i18n = useI18n();
const router = useRouter();
const rootStore = useRootStore();
const rolesStore = useRolesStore();
const { showToast, showError } = useToast();
/** A search sends a request for each pause in typing. Only the newest one may show its result. */
const listFetch = useLatestFetch();

const list = ref<ServiceAccountListResponse>({ items: [], count: 0 });
const loading = ref(true);
/** True once a load succeeded. After a failed load, the empty state would be wrong. */
const loaded = ref(false);
const search = ref('');
const createOpen = ref(false);
const tableOptions = ref<TableOptions>({ page: 0, itemsPerPage: 10, sortBy: [] });

/** The action that waits for a confirmation. Enable needs none. */
const pending = ref<{ action: 'disable' | 'delete'; account: ServiceAccountResponse } | null>(null);
const confirming = ref(false);

/** The empty state is for an instance without accounts, not for a search without matches. */
const isEmpty = computed(() => loaded.value && list.value.count === 0 && !search.value.trim());

async function load({ page, itemsPerPage }: TableOptions = tableOptions.value) {
	const isLatest = listFetch.next();
	loading.value = true;
	try {
		const result = await getServiceAccounts(rootStore.restApiContext, {
			skip: page * itemsPerPage,
			take: itemsPerPage,
			search: search.value.trim() || undefined,
		});
		if (!isLatest()) return;
		list.value = result;
		loaded.value = true;
		if (!search.value.trim()) emit('count', list.value.count);
	} catch (error) {
		if (isLatest()) showError(error, i18n.baseText('settings.serviceAccounts.list.error'));
	} finally {
		if (isLatest()) loading.value = false;
	}
}

const debouncedSearch = useDebounceFn(() => {
	tableOptions.value.page = 0;
	void load();
}, getDebounceTime(DEBOUNCE_TIME.INPUT.SEARCH));

function onSearch(value: string) {
	search.value = value;
	void debouncedSearch();
}

async function onAction(account: ServiceAccountResponse, action: ServiceAccountAction) {
	if (action === 'open') {
		await router.push({
			name: VIEWS.SERVICE_ACCOUNT_SETTINGS,
			params: { [SERVICE_ACCOUNT_ROUTE_PARAM]: account.id },
		});
		return;
	}
	if (action !== 'enable') {
		pending.value = { action, account };
		return;
	}
	try {
		await enableServiceAccount(rootStore.restApiContext, account.id);
		showToast({
			type: 'success',
			title: i18n.baseText('settings.serviceAccounts.enabled', {
				interpolate: { name: account.name },
			}),
		});
		await load();
	} catch (error) {
		showError(error, i18n.baseText('settings.serviceAccounts.action.error'));
	}
}

async function onConfirm() {
	if (!pending.value) return;
	const { action, account } = pending.value;
	confirming.value = true;
	try {
		if (action === 'disable') {
			await disableServiceAccount(rootStore.restApiContext, account.id);
			showToast({
				type: 'success',
				title: i18n.baseText('settings.serviceAccounts.disableDialog.done'),
			});
		} else {
			await deleteServiceAccount(rootStore.restApiContext, account.id);
			showToast({
				type: 'success',
				title: i18n.baseText('settings.serviceAccounts.deleted', {
					interpolate: { name: account.name },
				}),
			});
		}
		pending.value = null;
		await load();
	} catch (error) {
		showError(error, i18n.baseText('settings.serviceAccounts.action.error'));
	} finally {
		confirming.value = false;
	}
}

const dialogTitle = computed(() => {
	if (!pending.value) return '';
	const key =
		pending.value.action === 'disable'
			? 'settings.serviceAccounts.disableDialog.title'
			: 'settings.serviceAccounts.deleteDialog.title';
	return i18n.baseText(key, { interpolate: { name: pending.value.account.name } });
});

onMounted(async () => {
	// The role column and the role picker show the names of custom roles.
	if (!rolesStore.roles.global.length) void rolesStore.fetchRoles();
	await load();
});
</script>

<template>
	<div data-test-id="service-accounts-tab">
		<N8nEmptyState
			v-if="isEmpty"
			:heading="i18n.baseText('settings.serviceAccounts.empty.title')"
			:description="i18n.baseText('settings.serviceAccounts.empty.description')"
			:button-text="i18n.baseText('settings.serviceAccounts.create')"
			:icon="{ type: 'icon', value: 'user-round-key' }"
			data-test-id="service-accounts-empty-state"
			@click:button="createOpen = true"
		/>
		<template v-else>
			<div :class="$style.toolbar">
				<N8nInput
					:class="$style.search"
					:model-value="search"
					:placeholder="i18n.baseText('settings.serviceAccounts.search.placeholder')"
					clearable
					data-test-id="service-accounts-search"
					@update:model-value="onSearch"
				>
					<template #prefix>
						<N8nIcon icon="search" />
					</template>
				</N8nInput>
				<N8nButton
					:label="i18n.baseText('settings.serviceAccounts.create')"
					size="large"
					data-test-id="create-service-account-button"
					@click="createOpen = true"
				/>
			</div>
			<N8nText
				v-if="loaded && list.count === 0"
				color="text-light"
				data-test-id="service-accounts-no-results"
			>
				{{ i18n.baseText('settings.serviceAccounts.search.noResults') }}
			</N8nText>
			<ServiceAccountsTable
				v-else
				v-model:table-options="tableOptions"
				:items="list.items"
				:count="list.count"
				:loading="loading"
				@update:options="load"
				@action="onAction"
			/>
		</template>
		<CreateServiceAccountDialog v-model:open="createOpen" @created="load()" />
		<N8nAlertDialog
			:open="pending !== null"
			:title="dialogTitle"
			:description="
				pending?.action === 'disable'
					? i18n.baseText('settings.serviceAccounts.disableDialog.description')
					: i18n.baseText('settings.serviceAccounts.deleteDialog.description')
			"
			:action-label="
				pending?.action === 'disable'
					? i18n.baseText('settings.serviceAccounts.disableDialog.action')
					: i18n.baseText('settings.serviceAccounts.deleteDialog.action')
			"
			action-variant="destructive"
			:cancel-label="i18n.baseText('settings.serviceAccounts.actions.cancel')"
			:loading="confirming"
			size="medium"
			data-test-id="service-account-confirm-dialog"
			@update:open="(open: boolean) => !open && !confirming && (pending = null)"
			@cancel="pending = null"
			@action="onConfirm"
		/>
	</div>
</template>

<style lang="scss" module>
.toolbar {
	display: flex;
	justify-content: space-between;
	gap: var(--spacing--sm);
	margin: 0 0 var(--spacing--sm);
}

.search {
	max-width: 300px;
}
</style>
