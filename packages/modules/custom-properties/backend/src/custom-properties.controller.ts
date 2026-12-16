import {
	CreateCustomPropertyDefinitionDto,
	type CustomPropertyDefinitionResponse,
	UpdateCustomPropertyDefinitionDto,
} from '@n8n/api-types';
import type { AuthenticatedRequest } from '@n8n/db';
import {
	Body,
	Delete,
	Get,
	GlobalScope,
	Param,
	Patch,
	Post,
	RestController,
} from '@n8n/decorators';
import type { Response } from 'express';

import { CustomPropertiesService } from './custom-properties.service';

/**
 * The admin API of custom property definitions. The module registers it only
 * when the feature flag is on. See `CustomPropertiesModule`.
 */
@RestController('/properties')
export class CustomPropertiesController {
	constructor(private readonly customProperties: CustomPropertiesService) {}

	@Get('/')
	@GlobalScope('property:read')
	async list(
		_req: AuthenticatedRequest,
		_res: Response,
	): Promise<CustomPropertyDefinitionResponse[]> {
		return await this.customProperties.list();
	}

	@Post('/')
	@GlobalScope('property:create')
	async create(
		req: AuthenticatedRequest,
		_res: Response,
		@Body body: CreateCustomPropertyDefinitionDto,
	): Promise<CustomPropertyDefinitionResponse> {
		return await this.customProperties.create(req.user, body, req.ctx ?? {});
	}

	@Patch('/:id')
	@GlobalScope('property:update')
	async update(
		req: AuthenticatedRequest,
		_res: Response,
		@Param('id') id: string,
		@Body body: UpdateCustomPropertyDefinitionDto,
	): Promise<CustomPropertyDefinitionResponse> {
		return await this.customProperties.update(req.user, id, body, req.ctx ?? {});
	}

	@Delete('/:id')
	@GlobalScope('property:delete')
	async delete(
		req: AuthenticatedRequest,
		_res: Response,
		@Param('id') id: string,
	): Promise<{ success: true }> {
		await this.customProperties.delete(req.user, id, req.ctx ?? {});
		return { success: true };
	}

	/** An option delete is a hard delete, like a definition delete, so it needs `property:delete`. */
	@Delete('/:id/options/:optionId')
	@GlobalScope('property:delete')
	async deleteOption(
		req: AuthenticatedRequest,
		_res: Response,
		@Param('id') id: string,
		@Param('optionId') optionId: string,
	): Promise<CustomPropertyDefinitionResponse> {
		return await this.customProperties.deleteOption(req.user, id, optionId, req.ctx ?? {});
	}
}
