<script lang="ts" setup>
import { computed, onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import {
	MAX_ACTIVE_SERVICE_ACCOUNT_CREDENTIALS,
	type ServiceAccountCredentialCreatedResponse,
	type ServiceAccountCredentialResponse,
	type ServiceAccountResponse,
} from '@n8n/api-types';
import {
	N8nAlertDialog,
	N8nBadge,
	N8nButton,
	N8nCallout,
	N8nCopyInput,
	N8nEmptyState,
	N8nIcon,
	N8nLink,
	N8nText,
} from '@n8n/design-system';
import { VIEWS } from '@n8n/frontend-constants/views';
import { useI18n } from '@n8n/i18n';
import { useToast } from '@n8n/composables/useToast';
import {
	getServiceAccount,
	getServiceAccountCredentials,
	revokeServiceAccountCredential,
} from '@n8n/rest-api-client';
import { useRootStore } from '@n8n/stores/useRootStore';
import { useDocumentTitle } from '@/app/composables/useDocumentTitle';
import { SERVICE_ACCOUNT_ROUTE_PARAM } from '@/features/settings/users/users.constants';
import ClientSecretRevealDialog from '@/features/settings/users/components/ClientSecretRevealDialog.vue';
import ClientSecretsTable from '@/features/settings/users/components/ClientSecretsTable.vue';
import GenerateClientSecretDialog from '@/features/settings/users/components/GenerateClientSecretDialog.vue';

const route = useRoute();
const i18n = useI18n();
const rootStore = useRootStore();
const documentTitle = useDocumentTitle();
const { showToast, showError } = useToast();

const id = computed(() => String(route.params[SERVICE_ACCOUNT_ROUTE_PARAM]));
const account = ref<ServiceAccountResponse | null>(null);
const credentials = ref<ServiceAccountCredentialResponse[]>([]);
/** True once the credentials loaded. After a failed load, the empty state would be wrong. */
const credentialsLoaded = ref(false);
const generateOpen = ref(false);
const generated = ref<ServiceAccountCredentialCreatedResponse | null>(null);
const revoking = ref<ServiceAccountCredentialResponse | null>(null);
const revokeInProgress = ref(false);

const activeCount = computed(
	() => credentials.value.filter((credential) => credential.status === 'active').length,
);
const atLimit = computed(() => activeCount.value >= MAX_ACTIVE_SERVICE_ACCOUNT_CREDENTIALS);

const backTo = { name: VIEWS.USERS_SETTINGS, query: { tab: 'service' } };

async function loadCredentials() {
	try {
		credentials.value = await getServiceAccountCredentials(rootStore.restApiContext, id.value);
		credentialsLoaded.value = true;
	} catch (error) {
		showError(error, i18n.baseText('settings.serviceAccounts.secrets.loadError'));
	}
}

async function load() {
	try {
		const [loaded] = await Promise.all([
			getServiceAccount(rootStore.restApiContext, id.value),
			loadCredentials(),
		]);
		account.value = loaded;
		documentTitle.set(loaded.name);
	} catch (error) {
		showError(error, i18n.baseText('settings.serviceAccounts.detail.loadError'));
	}
}

async function onGenerated(response: ServiceAccountCredentialCreatedResponse) {
	generated.value = response;
	await loadCredentials();
}

async function onRevoke() {
	if (!revoking.value) return;
	revokeInProgress.value = true;
	try {
		await revokeServiceAccountCredential(rootStore.restApiContext, id.value, revoking.value.id);
		showToast({
			type: 'success',
			title: i18n.baseText('settings.serviceAccounts.secrets.revoked'),
		});
		revoking.value = null;
		await loadCredentials();
	} catch (error) {
		showError(error, i18n.baseText('settings.serviceAccounts.secrets.revokeError'));
	} finally {
		revokeInProgress.value = false;
	}
}

onMounted(load);
</script>

<template>
	<div :class="$style.page" data-test-id="service-account-page">
		<N8nLink :to="backTo" :class="$style.back" data-test-id="service-account-back">
			<N8nIcon icon="arrow-left" size="small" />
			{{ i18n.baseText('settings.serviceAccounts.detail.back') }}
		</N8nLink>

		<template v-if="account">
			<header :class="$style.header">
				<span :class="$style.avatar" aria-hidden="true">
					<N8nIcon icon="key-round" color="text-base" />
				</span>
				<div :class="$style.identity">
					<div :class="$style.title">
						<N8nText
							tag="h1"
							size="large"
							color="text-dark"
							bold
							data-test-id="service-account-title"
						>
							{{ account.name }}
						</N8nText>
						<N8nBadge v-if="account.disabled" variant="outline" size="small">
							{{ i18n.baseText('settings.serviceAccounts.status.disabled') }}
						</N8nBadge>
					</div>
					<N8nText v-if="account.description" color="text-light">{{ account.description }}</N8nText>
				</div>
			</header>

			<section :class="$style.section">
				<N8nText tag="h2" size="medium" color="text-dark" bold>
					{{ i18n.baseText('settings.serviceAccounts.secrets.title') }}
				</N8nText>

				<div :class="$style.toolbar">
					<div :class="$style.clientId">
						<N8nText color="text-dark">{{
							i18n.baseText('settings.serviceAccounts.secrets.clientId')
						}}</N8nText>
						<N8nCopyInput
							v-if="account.clientId"
							:value="account.clientId"
							:label="i18n.baseText('settings.serviceAccounts.secrets.clientId')"
							:copy-label="i18n.baseText('settings.serviceAccounts.createDialog.copy')"
							:copied-label="i18n.baseText('settings.serviceAccounts.createDialog.copied')"
							:class="$style.clientIdInput"
							data-test-id="service-account-client-id"
						/>
					</div>
					<div :class="$style.counter">
						<N8nText
							size="small"
							color="text-base"
							role="status"
							data-test-id="client-secrets-count"
						>
							{{
								i18n.baseText('settings.serviceAccounts.secrets.activeCount', {
									interpolate: {
										count: activeCount,
										max: MAX_ACTIVE_SERVICE_ACCOUNT_CREDENTIALS,
									},
								})
							}}
						</N8nText>
						<N8nButton
							v-if="credentials.length"
							:label="i18n.baseText('settings.serviceAccounts.secrets.generate')"
							:disabled="atLimit"
							data-test-id="generate-client-secret-button"
							@click="generateOpen = true"
						/>
					</div>
				</div>

				<template v-if="credentials.length">
					<N8nCallout v-if="atLimit" theme="warning" data-test-id="client-secrets-limit">
						{{
							i18n.baseText('settings.serviceAccounts.secrets.limit', {
								interpolate: { max: MAX_ACTIVE_SERVICE_ACCOUNT_CREDENTIALS },
							})
						}}
					</N8nCallout>
					<ClientSecretsTable :credentials="credentials" @revoke="revoking = $event" />
					<N8nText size="small" color="text-base">
						{{
							activeCount
								? i18n.baseText('settings.serviceAccounts.secrets.rotateHint')
								: i18n.baseText('settings.serviceAccounts.secrets.noActive')
						}}
					</N8nText>
				</template>
				<N8nEmptyState
					v-else-if="credentialsLoaded"
					:icon="{ type: 'icon', value: 'key-round' }"
					:heading="i18n.baseText('settings.serviceAccounts.secrets.empty.title')"
					:description="i18n.baseText('settings.serviceAccounts.secrets.empty.description')"
					:button-text="i18n.baseText('settings.serviceAccounts.secrets.generate')"
					data-test-id="client-secrets-empty-state"
					@click:button="generateOpen = true"
				/>
			</section>

			<GenerateClientSecretDialog
				v-model:open="generateOpen"
				:service-account-id="account.id"
				:disabled="account.disabled"
				@generated="onGenerated"
			/>
			<ClientSecretRevealDialog
				:generated="generated"
				:account-name="account.name"
				@close="generated = null"
			/>
			<N8nAlertDialog
				:open="revoking !== null"
				:title="i18n.baseText('settings.serviceAccounts.secrets.revokeDialog.title')"
				:description="i18n.baseText('settings.serviceAccounts.secrets.revokeDialog.description')"
				:action-label="i18n.baseText('settings.serviceAccounts.secrets.revokeDialog.action')"
				action-variant="destructive"
				:cancel-label="i18n.baseText('settings.serviceAccounts.actions.cancel')"
				:loading="revokeInProgress"
				size="medium"
				data-test-id="revoke-client-secret-dialog"
				@update:open="(open: boolean) => !open && !revokeInProgress && (revoking = null)"
				@cancel="revoking = null"
				@action="onRevoke"
			/>
		</template>
	</div>
</template>

<style lang="scss" module>
.page {
	display: flex;
	flex-direction: column;
	gap: var(--spacing--lg);
	padding-bottom: var(--spacing--lg);
}

.back {
	display: inline-flex;
	align-items: center;
	gap: var(--spacing--2xs);
}

.header {
	display: flex;
	align-items: center;
	gap: var(--spacing--sm);
}

.avatar {
	display: flex;
	flex-shrink: 0;
	align-items: center;
	justify-content: center;
	width: var(--spacing--2xl);
	height: var(--spacing--2xl);
	border: var(--border);
	border-radius: 50%;
}

.identity {
	display: flex;
	flex-direction: column;
	gap: var(--spacing--5xs);
}

.title {
	display: flex;
	align-items: center;
	gap: var(--spacing--2xs);
}

.section {
	display: flex;
	flex-direction: column;
	gap: var(--spacing--sm);
}

.toolbar {
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	justify-content: space-between;
	gap: var(--spacing--sm);
}

.clientId {
	display: flex;
	flex: 1;
	align-items: center;
	gap: var(--spacing--sm);
}

.clientIdInput {
	flex: 1;
	max-width: 480px;
}

.counter {
	display: flex;
	align-items: center;
	gap: var(--spacing--sm);
}
</style>
