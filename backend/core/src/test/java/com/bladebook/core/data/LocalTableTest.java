package com.bladebook.core.data;

import org.junit.jupiter.api.Test;
import software.amazon.awssdk.services.dynamodb.model.DescribeTableRequest;
import software.amazon.awssdk.services.dynamodb.model.KeySchemaElement;

import static org.assertj.core.api.Assertions.assertThat;

class LocalTableTest {

    @Test
    void makesTheTableWithPkAndSkAndCanRunTwice() {
        DynamoDbLocal.Fixture fixture = DynamoDbLocal.freshTable();
        LocalTable.ensure(fixture.clients.forSetup(), fixture.table); // second run is a no-op

        var keys = fixture.clients.forSetup().describeTable(DescribeTableRequest.builder().tableName(fixture.table).build())
                .table().keySchema();
        assertThat(keys).extracting(KeySchemaElement::attributeName).containsExactly("PK", "SK");
    }

    @Test
    void hasGsi1ByClientForTheFamilysOwnSeats() {
        DynamoDbLocal.Fixture fixture = DynamoDbLocal.freshTable();
        var gsis = fixture.clients.forSetup().describeTable(DescribeTableRequest.builder().tableName(fixture.table).build())
                .table().globalSecondaryIndexes();
        var gsi1 = gsis.stream().filter(gsi -> gsi.indexName().equals("GSI1")).findFirst().orElseThrow();
        assertThat(gsi1.keySchema()).extracting(KeySchemaElement::attributeName).containsExactly("GSI1PK", "GSI1SK");
    }

    @Test
    void hasGsi4ForTheSweepsDeadlines() {
        DynamoDbLocal.Fixture fixture = DynamoDbLocal.freshTable();
        var gsis = fixture.clients.forSetup().describeTable(DescribeTableRequest.builder().tableName(fixture.table).build())
                .table().globalSecondaryIndexes();
        assertThat(gsis).extracting(gsi -> gsi.indexName()).containsExactlyInAnyOrder("GSI1", "GSI2", "GSI3", "GSI4");
        var gsi4 = gsis.stream().filter(gsi -> gsi.indexName().equals("GSI4")).findFirst().orElseThrow();
        assertThat(gsi4.keySchema()).extracting(KeySchemaElement::attributeName).containsExactly("GSI4PK", "GSI4SK");
    }

    @Test
    void aTableMadeBeforeTheIndexesGetsThemAdded() {
        DynamoDbLocal.Fixture fixture = DynamoDbLocal.freshTable();
        String old = fixture.table + "-old";
        var db = fixture.clients.forSetup();
        db.createTable(request -> request.tableName(old).billingMode(software.amazon.awssdk.services.dynamodb.model.BillingMode.PAY_PER_REQUEST)
                .attributeDefinitions(
                        attribute -> attribute.attributeName("PK").attributeType(software.amazon.awssdk.services.dynamodb.model.ScalarAttributeType.S),
                        attribute -> attribute.attributeName("SK").attributeType(software.amazon.awssdk.services.dynamodb.model.ScalarAttributeType.S))
                .keySchema(key -> key.attributeName("PK").keyType(software.amazon.awssdk.services.dynamodb.model.KeyType.HASH),
                        key -> key.attributeName("SK").keyType(software.amazon.awssdk.services.dynamodb.model.KeyType.RANGE)));

        LocalTable.ensure(db, old);

        var gsis = db.describeTable(DescribeTableRequest.builder().tableName(old).build()).table().globalSecondaryIndexes();
        assertThat(gsis).extracting(gsi -> gsi.indexName()).containsExactlyInAnyOrder("GSI1", "GSI2", "GSI3", "GSI4");
    }
}
