import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { FamiliesService } from './families.service';
import { CreateFamilyDto } from './dto/create-family.dto';
import { AddMemberDto } from './dto/add-member.dto';
import { CreatePersonDto } from './dto/create-person.dto';
import { TransferOwnershipDto } from './dto/transfer-ownership.dto';
import { DeleteFamilyDto } from './dto/delete-family.dto';
import { UpdateMemberRoleDto } from './dto/update-member-role.dto';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { GetUser } from '../../common/decorators/get-user.decorator';

@ApiTags('Families')
@Controller('families')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
export class FamiliesController {
  constructor(private readonly familiesService: FamiliesService) {}

  @Post()
  @ApiOperation({ summary: 'Criar novo grupo familiar' })
  @ApiResponse({ status: 201, description: 'Família criada com sucesso' })
  async create(@GetUser('id') userId: string, @Body() dto: CreateFamilyDto) {
    return this.familiesService.create(userId, dto);
  }

  @Get()
  @ApiOperation({ summary: 'Listar famílias das quais o usuário é membro' })
  async getUserFamilies(@GetUser('id') userId: string) {
    return this.familiesService.getUserFamilies(userId);
  }

  // Rotas estáticas de convites do usuário DEVEM vir antes de @Get(':id')
  @Get('invitations/pending')
  @ApiOperation({ summary: 'Listar convites familiares pendentes recebidos pelo usuário' })
  async listPendingInvitations(@GetUser('id') userId: string) {
    return this.familiesService.listPendingInvitations(userId);
  }

  @Post('invitations/:invitationId/accept')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Aceitar convite para ingressar em um grupo familiar (LGPD)' })
  async acceptInvitation(
    @GetUser('id') userId: string,
    @Param('invitationId') invitationId: string,
  ) {
    return this.familiesService.acceptInvitation(userId, invitationId);
  }

  @Post('invitations/:invitationId/decline')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Recusar convite para ingressar em um grupo familiar (LGPD)' })
  async declineInvitation(
    @GetUser('id') userId: string,
    @Param('invitationId') invitationId: string,
  ) {
    return this.familiesService.declineInvitation(userId, invitationId);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Obter detalhes de uma família por ID' })
  async getFamily(
    @GetUser('id') userId: string,
    @Param('id') familyId: string,
  ) {
    return this.familiesService.getFamily(userId, familyId);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Excluir grupo familiar solo (exclusivo do proprietário)' })
  async deleteFamily(
    @GetUser('id') userId: string,
    @Param('id') familyId: string,
    @Body() dto: DeleteFamilyDto,
  ) {
    return this.familiesService.deleteFamily(userId, familyId, dto);
  }

  @Post(':id/invitations')
  @ApiOperation({ summary: 'Convidar usuário por e-mail para o grupo familiar (requer aceite)' })
  async inviteMember(
    @GetUser('id') userId: string,
    @Param('id') familyId: string,
    @Body() dto: AddMemberDto,
  ) {
    return this.familiesService.inviteMember(userId, familyId, dto);
  }

  @Get(':id/invitations')
  @ApiOperation({ summary: 'Listar convites pendentes enviados pelo grupo familiar' })
  async listFamilyInvitations(
    @GetUser('id') userId: string,
    @Param('id') familyId: string,
  ) {
    return this.familiesService.listFamilyInvitations(userId, familyId);
  }

  @Delete(':id/invitations/:invitationId')
  @ApiOperation({ summary: 'Cancelar convite pendente enviado pelo grupo familiar' })
  async cancelInvitation(
    @GetUser('id') userId: string,
    @Param('id') familyId: string,
    @Param('invitationId') invitationId: string,
  ) {
    return this.familiesService.cancelInvitation(userId, familyId, invitationId);
  }

  @Post(':id/leave')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Sair voluntariamente de um grupo familiar (não-OWNER)' })
  async leaveFamily(
    @GetUser('id') userId: string,
    @Param('id') familyId: string,
  ) {
    return this.familiesService.leaveFamily(userId, familyId);
  }

  @Patch(':id/transfer-ownership')
  @ApiOperation({ summary: 'Transferir titularidade (OWNER) para outro membro da família' })
  async transferOwnership(
    @GetUser('id') userId: string,
    @Param('id') familyId: string,
    @Body() dto: TransferOwnershipDto,
  ) {
    return this.familiesService.transferOwnership(userId, familyId, dto.newOwnerUserId);
  }

  @Post(':id/members')
  @ApiOperation({ summary: 'Convidar novo membro ao grupo familiar (delega para convite pendente)' })
  async addMember(
    @GetUser('id') userId: string,
    @Param('id') familyId: string,
    @Body() dto: AddMemberDto,
  ) {
    return this.familiesService.addMember(userId, familyId, dto);
  }

  @Patch(':id/members/:memberId')
  @ApiOperation({ summary: 'Alterar o nível de acesso (papel) de um membro do grupo familiar' })
  async updateMemberRole(
    @GetUser('id') userId: string,
    @Param('id') familyId: string,
    @Param('memberId') targetUserId: string,
    @Body() dto: UpdateMemberRoleDto,
  ) {
    return this.familiesService.updateMemberRole(userId, familyId, targetUserId, dto);
  }

  @Delete(':id/members/:memberId')
  @ApiOperation({ summary: 'Remover membro do grupo familiar' })
  async removeMember(
    @GetUser('id') userId: string,
    @Param('id') familyId: string,
    @Param('memberId') targetUserId: string,
  ) {
    return this.familiesService.removeMember(userId, familyId, targetUserId);
  }

  @Get(':id/people')
  @ApiOperation({ summary: 'Listar pessoas do grupo familiar (com e sem login)' })
  async getFamilyPeople(
    @GetUser('id') userId: string,
    @Param('id') familyId: string,
  ) {
    return this.familiesService.getFamilyPeople(userId, familyId);
  }

  @Post(':id/people')
  @ApiOperation({ summary: 'Cadastrar nova pessoa sem login no grupo familiar' })
  async createPerson(
    @GetUser('id') userId: string,
    @Param('id') familyId: string,
    @Body() dto: CreatePersonDto,
  ) {
    return this.familiesService.createPerson(userId, familyId, dto);
  }

  @Patch(':id/people/:personId')
  @ApiOperation({ summary: 'Atualizar dados de pessoa no grupo familiar' })
  async updatePerson(
    @GetUser('id') userId: string,
    @Param('id') familyId: string,
    @Param('personId') personId: string,
    @Body() dto: Partial<CreatePersonDto>,
  ) {
    return this.familiesService.updatePerson(userId, familyId, personId, dto);
  }

  @Delete(':id/people/:personId')
  @ApiOperation({ summary: 'Remover pessoa sem login do grupo familiar' })
  async removePerson(
    @GetUser('id') userId: string,
    @Param('id') familyId: string,
    @Param('personId') personId: string,
  ) {
    return this.familiesService.removePerson(userId, familyId, personId);
  }
}
