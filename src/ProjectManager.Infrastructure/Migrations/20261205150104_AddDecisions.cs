using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace ProjectManager.Infrastructure.Migrations
{
    /// <inheritdoc />
    public partial class AddDecisions : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "Decisions",
                columns: table => new
                {
                    Id = table.Column<int>(type: "INTEGER", nullable: false)
                        .Annotation("Sqlite:Autoincrement", true),
                    ProjectId = table.Column<int>(type: "INTEGER", nullable: false),
                    Title = table.Column<string>(type: "TEXT", maxLength: 300, nullable: false),
                    Type = table.Column<string>(type: "TEXT", maxLength: 16, nullable: false),
                    Status = table.Column<string>(type: "TEXT", maxLength: 16, nullable: false),
                    DecidedDate = table.Column<DateTime>(type: "TEXT", nullable: true),
                    Content = table.Column<string>(type: "TEXT", nullable: false),
                    Background = table.Column<string>(type: "TEXT", nullable: false),
                    Alternatives = table.Column<string>(type: "TEXT", nullable: false),
                    EvidenceLinks = table.Column<string>(type: "TEXT", nullable: false),
                    SourceMeetingId = table.Column<int>(type: "INTEGER", nullable: true),
                    SourceText = table.Column<string>(type: "TEXT", maxLength: 500, nullable: false),
                    DeciderResourceId = table.Column<int>(type: "INTEGER", nullable: true),
                    DeciderName = table.Column<string>(type: "TEXT", maxLength: 200, nullable: false),
                    Consulted = table.Column<string>(type: "TEXT", maxLength: 500, nullable: false),
                    Impact = table.Column<string>(type: "TEXT", maxLength: 16, nullable: false),
                    ReviewCondition = table.Column<string>(type: "TEXT", maxLength: 500, nullable: false),
                    ReviewDate = table.Column<DateTime>(type: "TEXT", nullable: true),
                    WithdrawnReason = table.Column<string>(type: "TEXT", maxLength: 500, nullable: false),
                    SupersedesId = table.Column<int>(type: "INTEGER", nullable: true),
                    WbsVersionId = table.Column<int>(type: "INTEGER", nullable: true),
                    CustomFieldsJson = table.Column<string>(type: "TEXT", nullable: false, defaultValue: ""),
                    CreatedAt = table.Column<DateTime>(type: "TEXT", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "TEXT", nullable: false),
                    CreatedBy = table.Column<string>(type: "TEXT", maxLength: 200, nullable: false),
                    UpdatedBy = table.Column<string>(type: "TEXT", maxLength: 200, nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_Decisions", x => x.Id);
                    table.ForeignKey(
                        name: "FK_Decisions_Decisions_SupersedesId",
                        column: x => x.SupersedesId,
                        principalTable: "Decisions",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_Decisions_Meetings_SourceMeetingId",
                        column: x => x.SourceMeetingId,
                        principalTable: "Meetings",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_Decisions_Projects_ProjectId",
                        column: x => x.ProjectId,
                        principalTable: "Projects",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_Decisions_Resources_DeciderResourceId",
                        column: x => x.DeciderResourceId,
                        principalTable: "Resources",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                    table.ForeignKey(
                        name: "FK_Decisions_WbsVersions_WbsVersionId",
                        column: x => x.WbsVersionId,
                        principalTable: "WbsVersions",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.SetNull);
                });

            migrationBuilder.CreateTable(
                name: "DecisionDevInfoLinks",
                columns: table => new
                {
                    Id = table.Column<int>(type: "INTEGER", nullable: false)
                        .Annotation("Sqlite:Autoincrement", true),
                    DecisionId = table.Column<int>(type: "INTEGER", nullable: false),
                    DevInfoItemId = table.Column<int>(type: "INTEGER", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_DecisionDevInfoLinks", x => x.Id);
                    table.ForeignKey(
                        name: "FK_DecisionDevInfoLinks_Decisions_DecisionId",
                        column: x => x.DecisionId,
                        principalTable: "Decisions",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_DecisionDevInfoLinks_DevInfoItems_DevInfoItemId",
                        column: x => x.DevInfoItemId,
                        principalTable: "DevInfoItems",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "DecisionIssueLinks",
                columns: table => new
                {
                    Id = table.Column<int>(type: "INTEGER", nullable: false)
                        .Annotation("Sqlite:Autoincrement", true),
                    DecisionId = table.Column<int>(type: "INTEGER", nullable: false),
                    IssueId = table.Column<int>(type: "INTEGER", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_DecisionIssueLinks", x => x.Id);
                    table.ForeignKey(
                        name: "FK_DecisionIssueLinks_Decisions_DecisionId",
                        column: x => x.DecisionId,
                        principalTable: "Decisions",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_DecisionIssueLinks_Issues_IssueId",
                        column: x => x.IssueId,
                        principalTable: "Issues",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateTable(
                name: "DecisionWbsLinks",
                columns: table => new
                {
                    Id = table.Column<int>(type: "INTEGER", nullable: false)
                        .Annotation("Sqlite:Autoincrement", true),
                    DecisionId = table.Column<int>(type: "INTEGER", nullable: false),
                    WbsItemId = table.Column<int>(type: "INTEGER", nullable: false),
                    CreatedAt = table.Column<DateTime>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_DecisionWbsLinks", x => x.Id);
                    table.ForeignKey(
                        name: "FK_DecisionWbsLinks_Decisions_DecisionId",
                        column: x => x.DecisionId,
                        principalTable: "Decisions",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                    table.ForeignKey(
                        name: "FK_DecisionWbsLinks_WbsItems_WbsItemId",
                        column: x => x.WbsItemId,
                        principalTable: "WbsItems",
                        principalColumn: "Id",
                        onDelete: ReferentialAction.Cascade);
                });

            migrationBuilder.CreateIndex(
                name: "IX_DecisionDevInfoLinks_DecisionId_DevInfoItemId",
                table: "DecisionDevInfoLinks",
                columns: new[] { "DecisionId", "DevInfoItemId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_DecisionDevInfoLinks_DevInfoItemId",
                table: "DecisionDevInfoLinks",
                column: "DevInfoItemId");

            migrationBuilder.CreateIndex(
                name: "IX_DecisionIssueLinks_DecisionId_IssueId",
                table: "DecisionIssueLinks",
                columns: new[] { "DecisionId", "IssueId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_DecisionIssueLinks_IssueId",
                table: "DecisionIssueLinks",
                column: "IssueId");

            migrationBuilder.CreateIndex(
                name: "IX_Decisions_DeciderResourceId",
                table: "Decisions",
                column: "DeciderResourceId");

            migrationBuilder.CreateIndex(
                name: "IX_Decisions_ProjectId_Status",
                table: "Decisions",
                columns: new[] { "ProjectId", "Status" });

            migrationBuilder.CreateIndex(
                name: "IX_Decisions_SourceMeetingId",
                table: "Decisions",
                column: "SourceMeetingId");

            migrationBuilder.CreateIndex(
                name: "IX_Decisions_SupersedesId",
                table: "Decisions",
                column: "SupersedesId");

            migrationBuilder.CreateIndex(
                name: "IX_Decisions_WbsVersionId",
                table: "Decisions",
                column: "WbsVersionId");

            migrationBuilder.CreateIndex(
                name: "IX_DecisionWbsLinks_DecisionId_WbsItemId",
                table: "DecisionWbsLinks",
                columns: new[] { "DecisionId", "WbsItemId" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_DecisionWbsLinks_WbsItemId",
                table: "DecisionWbsLinks",
                column: "WbsItemId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "DecisionDevInfoLinks");

            migrationBuilder.DropTable(
                name: "DecisionIssueLinks");

            migrationBuilder.DropTable(
                name: "DecisionWbsLinks");

            migrationBuilder.DropTable(
                name: "Decisions");
        }
    }
}
