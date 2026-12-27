import { Module } from '@nestjs/common';
import { PrismaModule } from '../../prisma/prisma.module';
import { AuditLogsModule } from '../audit-logs/audit-logs.module';
import { AccountsModule } from '../accounts/accounts.module';
import { CreditCardsModule } from '../credit-cards/credit-cards.module';
import { TransactionsModule } from '../transactions/transactions.module';
import { CategoriesModule } from '../categories/categories.module';
import { TagsModule } from '../tags/tags.module';
import { BudgetsModule } from '../budgets/budgets.module';
import { GoalsModule } from '../goals/goals.module';
import { ReportsModule } from '../reports/reports.module';
import { FamiliesModule } from '../families/families.module';
import { McpTokensController } from './mcp-tokens.controller';
import { McpController } from './mcp.controller';
import { McpTokensService } from './mcp-tokens.service';
import { McpAuditService } from './mcp-audit.service';
import { McpContextValidator } from './mcp-context.validator';
import { McpOriginGuard } from './guards/mcp-origin.guard';
import { McpAuthGuard } from './guards/mcp-auth.guard';
import { McpReadToolsService } from './tools/mcp-read-tools.service';
import { McpWriteToolsService } from './tools/mcp-write-tools.service';
import { McpServerFactory } from './mcp-server.factory';
import { WellKnownOAuthController } from './oauth/well-known-oauth.controller';
import { OAuthController } from './oauth/oauth.controller';
import { OAuthClientsService } from './oauth/oauth-clients.service';
import { OAuthService } from './oauth/oauth.service';

@Module({
  imports: [
    PrismaModule,
    AuditLogsModule,
    AccountsModule,
    CreditCardsModule,
    TransactionsModule,
    CategoriesModule,
    TagsModule,
    BudgetsModule,
    GoalsModule,
    ReportsModule,
    FamiliesModule,
  ],
  controllers: [
    WellKnownOAuthController,
    OAuthController,
    McpTokensController,
    McpController,
  ],
  providers: [
    McpTokensService,
    OAuthClientsService,
    OAuthService,
    McpAuditService,
    McpContextValidator,
    McpOriginGuard,
    McpAuthGuard,
    McpReadToolsService,
    McpWriteToolsService,
    McpServerFactory,
  ],
  exports: [McpTokensService, OAuthService],
})
export class McpModule {}
