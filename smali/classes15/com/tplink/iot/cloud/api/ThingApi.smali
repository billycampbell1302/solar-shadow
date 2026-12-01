.class public interface abstract Lcom/tplink/iot/cloud/api/ThingApi;
.super Ljava/lang/Object;
.source "r8-map-id-ef78c9a9df7475e0fdbce3ce31a6e86231b5ccbf0059b6270d6effeeba07ec9d"


# virtual methods
.method public abstract addAutoBiorhythmLightRule(Ljava/lang/String;Ljava/lang/String;Lcom/google/gson/g;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/google/gson/g;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/google/gson/g;",
            ")",
            "Lps1/r<",
            "Lcom/google/gson/g;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/rules/type/autoBiorhythmLight"
    .end annotation
.end method

.method public abstract addAwayModeRule(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleAwayMode;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleAwayMode;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleAwayMode;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleUpdateResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/rules/type/awayMode"
    .end annotation
.end method

.method public abstract addControlThing(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/mateswitch/ControlThingsRequest;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/mateswitch/ControlThingsRequest;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/mateswitch/ControlThingsRequest;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/mateswitch/FailThingListResponse;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/control/thing"
    .end annotation
.end method

.method public abstract addDeviceAccessPermission(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/resource/DeviceResourceAccessBody;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "subjectThingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/resource/DeviceResourceAccessBody;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/resource/DeviceResourceAccessBody;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/resource/DeviceResourceAccessAuthorizationResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{subjectThingName}/access/permission"
    .end annotation
.end method

.method public abstract addLightEffectRule(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleLightEffect;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleLightEffect;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleLightEffect;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleUpdateResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/rules/type/dynamicLightEffect"
    .end annotation
.end method

.method public abstract addScheduleRule(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleSchedule;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleSchedule;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleSchedule;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleUpdateResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/rules/type/schedule"
    .end annotation
.end method

.method public abstract addTimerRule(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleTimer;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleTimer;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleTimer;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleUpdateResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/rules/type/timer"
    .end annotation
.end method

.method public abstract batchGetThingsConfig(Ljava/lang/String;IILcom/tplink/iot/cloud/bean/thing/params/ThingBatchGetConfigParams;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # I
        .annotation runtime Lqy1/t;
            value = "page"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "pageSize"
        .end annotation
    .end param
    .param p4    # Lcom/tplink/iot/cloud/bean/thing/params/ThingBatchGetConfigParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "II",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingBatchGetConfigParams;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/common/PageListResult<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingBatchGetConfig;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v2/things/batch-get-things-config"
    .end annotation
.end method

.method public abstract batchSetThingsConfig(Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingBatchSetConfigParams;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Lcom/tplink/iot/cloud/bean/thing/params/ThingBatchSetConfigParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingBatchSetConfigParams;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingBatchSetConfigResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v2/things/batch-set-things-config"
    .end annotation
.end method

.method public abstract batchUnbindThing(Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingBatchUnbindParams;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Lcom/tplink/iot/cloud/bean/thing/params/ThingBatchUnbindParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingBatchUnbindParams;",
            ")",
            "Lps1/r<",
            "Ljava/util/List<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingBatchUnbindResult;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/batch-unbind"
    .end annotation
.end method

.method public abstract beginScanSubDevice(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/SubThingCategoryScanParams;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/params/SubThingCategoryScanParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/onboarding"
    .end annotation
.end method

.method public abstract bindDeviceByQRCode(Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingBindByQRCodeParams;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Lcom/tplink/iot/cloud/bean/thing/params/ThingBindByQRCodeParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingBindByQRCodeParams;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingBindByQRCodeResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/QRCode/bindDevice"
    .end annotation
.end method

.method public abstract bindSubDevices(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/SubThingAddListParams;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/params/SubThingAddListParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/onboarding/sub-things"
    .end annotation
.end method

.method public abstract createCustomizedEffect(Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingLightingEffectParams;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Lcom/tplink/iot/cloud/bean/thing/params/ThingLightingEffectParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingLightingEffectParams;",
            ")",
            "Lps1/r<",
            "Lcom/google/gson/g;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/lighting-effect/customized-effect"
    .end annotation
.end method

.method public abstract createCustomizedEffectV2(Ljava/lang/String;ILcom/tplink/iot/cloud/bean/thing/params/ThingLightingEffectParams;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # I
        .annotation runtime Lqy1/t;
            value = "version"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/params/ThingLightingEffectParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "I",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingLightingEffectParams;",
            ")",
            "Lps1/r<",
            "Lcom/google/gson/g;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v2/lighting-effect/customized-effect"
    .end annotation
.end method

.method public abstract createSubscribeDeviceMailRelationship(Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingSimCardOverLimitMailUpdateParamsList;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Lcom/tplink/iot/cloud/bean/thing/params/ThingSimCardOverLimitMailUpdateParamsList;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingSimCardOverLimitMailUpdateParamsList;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingOperateDevicesMailRelationshipResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/events/email-subscriptions"
    .end annotation
.end method

.method public abstract deleteControlThing(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/mateswitch/DeleteControlThingsRequest;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/mateswitch/DeleteControlThingsRequest;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/mateswitch/DeleteControlThingsRequest;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/mateswitch/FailThingListResponse;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/h;
        hasBody = true
        method = "DELETE"
        path = "{url}/v1/things/{thingName}/control/thing"
    .end annotation
.end method

.method public abstract deleteCustomizedEffect(Ljava/lang/String;Ljava/lang/String;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "id"
        .end annotation
    .end param
    .annotation runtime Lqy1/b;
        value = "{url}/v1/lighting-effect/customized-effect"
    .end annotation
.end method

.method public abstract deleteCustomizedEffectV2(Ljava/lang/String;Ljava/lang/String;I)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "effectIds"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "version"
        .end annotation
    .end param
    .annotation runtime Lqy1/b;
        value = "{url}/v2/lighting-effect/customized-effect"
    .end annotation
.end method

.method public abstract deleteDeviceAccessPermission(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/resource/DeviceResourceAccessBody;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "subjectThingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/resource/DeviceResourceAccessBody;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/resource/DeviceResourceAccessBody;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/resource/DeviceResourceAccessAuthorizationResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/h;
        hasBody = true
        method = "DELETE"
        path = "{url}/v1/things/{subjectThingName}/access/permission"
    .end annotation
.end method

.method public abstract deleteDeviceMailRelationship(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "deviceIds"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingOperateDevicesMailRelationshipResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/b;
        value = "{url}/v1/events/email-subscriptions"
    .end annotation
.end method

.method public abstract deleteDoorLockAllThingEventLogs(Ljava/lang/String;Ljava/lang/String;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation runtime Lqy1/b;
        value = "{url}/v1/things/{thingName}/doorlock/logs"
    .end annotation
.end method

.method public abstract deletePanoramaView(Ljava/lang/String;Ljava/lang/String;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation runtime Lqy1/b;
        value = "{url}/v1/things/{thingName}/fullView"
    .end annotation
.end method

.method public abstract deleteSyncStatus(Ljava/lang/String;Ljava/lang/String;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation runtime Lqy1/b;
        value = "{url}/v1/things/{thingName}/sync/status"
    .end annotation
.end method

.method public abstract deleteThingRule(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingRuleDeleteParams;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/params/ThingRuleDeleteParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/rules/batchDelete"
    .end annotation
.end method

.method public abstract editAutoBiorhythmLightRule(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Lcom/google/gson/g;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "ruleId"
        .end annotation
    .end param
    .param p4    # Lcom/google/gson/g;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/google/gson/g;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleUpdateResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/p;
        value = "{url}/v1/things/{thingName}/rules/{ruleId}/type/autoBiorhythmLight"
    .end annotation
.end method

.method public abstract executeThingService(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingServiceParams;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/params/ThingServiceParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingServiceParams;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingServiceResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/services"
    .end annotation
.end method

.method public abstract executeThingServiceQos0(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingServiceParams;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/params/ThingServiceParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/services/qos0"
    .end annotation
.end method

.method public abstract executeThingServiceSync(ZLjava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingServiceParams;)Lps1/r;
    .param p1    # Z
        .annotation runtime Lqy1/i;
            value = "isEdgeRequest"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p4    # Lcom/tplink/iot/cloud/bean/thing/params/ThingServiceParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(Z",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingServiceParams;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingServiceSyncResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/services-sync"
    .end annotation
.end method

.method public abstract executeThingServiceSyncV2(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingServiceParams;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/params/ThingServiceParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingServiceParams;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingServiceSyncResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v2/things/{thingName}/services-sync"
    .end annotation
.end method

.method public abstract exportHistoryDataReport(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingHistoryDataReportParams;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "dataType"
        .end annotation
    .end param
    .param p4    # Lcom/tplink/iot/cloud/bean/thing/params/ThingHistoryDataReportParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingHistoryDataReportParams;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingHistoryDataReportResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/history-data/{dataType}/report"
    .end annotation
.end method

.method public abstract getAutoBiorhythmLightRule(Ljava/lang/String;Ljava/lang/String;I)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "startIndex"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "I)",
            "Lps1/r<",
            "Lcom/google/gson/g;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/rules?ruleType=autoBiorhythmLight"
    .end annotation
.end method

.method public abstract getAwayModeRuleList(Ljava/lang/String;Ljava/lang/String;I)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "startIndex"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "I)",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleListResult<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleAwayMode;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/rules?ruleType=awayMode"
    .end annotation
.end method

.method public abstract getConnectInfo(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingConnectInfo;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/connect-info"
    .end annotation
.end method

.method public abstract getControlKey(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingControlKeyParam;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/params/ThingControlKeyParam;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingControlKeyParam;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingControlKeyResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/control-key"
    .end annotation
.end method

.method public abstract getControlThings(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/mateswitch/ControlThingsResponse;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/control/thing"
    .end annotation
.end method

.method public abstract getCustomAction(Ljava/lang/String;Ljava/lang/String;II)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "page"
        .end annotation
    .end param
    .param p4    # I
        .annotation runtime Lqy1/t;
            value = "pageSize"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "II)",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/common/PageListResult<",
            "Lcom/tplink/iot/cloud/bean/smart/common/SmartInfo;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/custom/action"
    .end annotation
.end method

.method public abstract getDeviceAccessPermissionList(Ljava/lang/String;Ljava/lang/String;Z)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Z
        .annotation runtime Lqy1/t;
            value = "isTargetDevice"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Z)",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/resource/DeviceResourceAccessPermissionResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/access/permission"
    .end annotation
.end method

.method public abstract getDeviceBindCode(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingBindCodeInfo;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/bind-code"
    .end annotation
.end method

.method public abstract getDeviceFunctionsConfiguration(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "functionNames"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/DeviceFunctionsResultList;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/support-function"
    .end annotation
.end method

.method public abstract getDeviceInfoByQRCode(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "qrCode"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingGetDeviceInfoByQRCodeResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/QRCode/deviceInfo"
    .end annotation
.end method

.method public abstract getDeviceOnlineStatusByQRCode(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "qrCode"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingGetDeviceOnlineStatusByQRCodeResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/QRCode/deviceOnlineStatus"
    .end annotation
.end method

.method public abstract getDistortionParam(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "distortionParamIds"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/camera/distortion/DistortionParams;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/distortionParam"
    .end annotation
.end method

.method public abstract getDoorLockThingEventLogList(Ljava/lang/String;Ljava/lang/String;Ljava/lang/Long;Ljava/lang/Long;Ljava/lang/Integer;Ljava/lang/Integer;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/Long;
        .annotation build Landroidx/annotation/Nullable;
        .end annotation

        .annotation runtime Lqy1/t;
            value = "afterTime"
        .end annotation
    .end param
    .param p4    # Ljava/lang/Long;
        .annotation build Landroidx/annotation/Nullable;
        .end annotation

        .annotation runtime Lqy1/t;
            value = "beforeTime"
        .end annotation
    .end param
    .param p5    # Ljava/lang/Integer;
        .annotation build Landroidx/annotation/Nullable;
        .end annotation

        .annotation runtime Lqy1/t;
            value = "fetchSize"
        .end annotation
    .end param
    .param p6    # Ljava/lang/Integer;
        .annotation runtime Lqy1/t;
            value = "fetchType"
        .end annotation
    .end param
    .param p7    # Ljava/lang/String;
        .annotation build Landroidx/annotation/Nullable;
        .end annotation

        .annotation runtime Lqy1/t;
            value = "saUserId"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/Long;",
            "Ljava/lang/Long;",
            "Ljava/lang/Integer;",
            "Ljava/lang/Integer;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingEventLogOfDoorLockResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/doorlock/logs"
    .end annotation
.end method

.method public abstract getDoorLockThingEventLogSetting(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingEventLogSetting;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/doorlock/log/setting"
    .end annotation
.end method

.method public abstract getFirmwareDownloadState(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/common/FirmwareDownloadState;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/firmwares/process"
    .end annotation
.end method

.method public abstract getGuardModeRuleList(Ljava/lang/String;Ljava/lang/String;I)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "startIndex"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "I)",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleListResult<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleGuardMode;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/rules?ruleType=guardMode"
    .end annotation
.end method

.method public abstract getHistoryData(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/Long;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "dataType"
        .end annotation
    .end param
    .param p4    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "timeRangeTypeList"
        .end annotation
    .end param
    .param p5    # Ljava/lang/Long;
        .annotation runtime Lqy1/t;
            value = "lastRefreshTime"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/Long;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingHistoryDataResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/history-data/{dataType}"
    .end annotation
.end method

.method public abstract getHistoryData(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/Long;Ljava/lang/Integer;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "dataType"
        .end annotation
    .end param
    .param p4    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "timeRangeTypeList"
        .end annotation
    .end param
    .param p5    # Ljava/lang/Long;
        .annotation runtime Lqy1/t;
            value = "lastRefreshTime"
        .end annotation
    .end param
    .param p6    # Ljava/lang/Integer;
        .annotation runtime Lqy1/t;
            value = "startIndex"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/Long;",
            "Ljava/lang/Integer;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingHistoryDataResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/history-data/{dataType}"
    .end annotation
.end method

.method public abstract getKasaOriginalSwitchInfo(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "originalThingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/KasaOriginalSwitchInfoListResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v2/things/{originalThingName}/switch-info"
    .end annotation
.end method

.method public abstract getLatestNextEvent(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "familyId"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingNextEvent;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v2/next-events/latest"
    .end annotation
.end method

.method public abstract getLightEffectRuleList(Ljava/lang/String;Ljava/lang/String;I)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "startIndex"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "I)",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleListResult<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleLightEffect;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/rules?ruleType=dynamicLightEffect"
    .end annotation
.end method

.method public abstract getMigrateState(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "status"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/MigrateSubDeviceStateList;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/migrating/sub-things"
    .end annotation
.end method

.method public abstract getMsgPushSettings(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "eventIds"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingMsgPushSettings;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/events/push-settings"
    .end annotation
.end method

.method public abstract getMusicRhythmModeConfigs(Ljava/lang/String;Ljava/lang/String;I)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "startIndex"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "I)",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleListResult<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleMusicRhythmMode;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/rules?ruleType=musicRhythmMode"
    .end annotation
.end method

.method public abstract getNextEvent(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/common/NextEvent;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/next-events"
    .end annotation
.end method

.method public abstract getNextEventList(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "familyId"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Ljava/util/List<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingNextEvent;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v2/next-events"
    .end annotation
.end method

.method public abstract getPanoramaView(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingPanoramaViewResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/fullView"
    .end annotation
.end method

.method public abstract getScanSubDeviceList(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/SubThingScanListResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/onboarding/sub-things"
    .end annotation
.end method

.method public abstract getScheduleRuleList(Ljava/lang/String;Ljava/lang/String;I)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "startIndex"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "I)",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleListResult<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleSchedule;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/rules?ruleType=schedule"
    .end annotation
.end method

.method public abstract getScreenManageDeviceConfig(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "terminalId"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "edgeThingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ScreenManageConfig;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/access-control/{terminalId}/controllable-config"
    .end annotation
.end method

.method public abstract getSmartControlScheduleRuleList(Ljava/lang/String;Ljava/lang/String;ILjava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "startIndex"
        .end annotation
    .end param
    .param p4    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "subType"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "I",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleListResult<",
            "Lcom/tplink/iot/cloud/bean/thing/result/SmartControlScheduleRules;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/rules?ruleType=smartControlSchedule"
    .end annotation
.end method

.method public abstract getSmartMode(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleListResult<",
            "Lcom/tplink/iot/cloud/bean/thing/result/rules/SmartModeV2;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/rules?ruleType=smartMode&startIndex=0"
    .end annotation
.end method

.method public abstract getSpecificThingShadowProperties(Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingPropertiesParams;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Lcom/tplink/iot/cloud/bean/thing/params/ThingPropertiesParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingPropertiesParams;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/SpecificThingShadowListResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/shadows/specific-properties"
    .end annotation
.end method

.method public abstract getSyncStatus(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/syncdevicestatus/common/BindSyncDeviceStatus;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/sync/status"
    .end annotation
.end method

.method public abstract getTRVDetailReports(Ljava/lang/String;Ljava/lang/String;IJ)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "startIndex"
        .end annotation
    .end param
    .param p4    # J
        .annotation runtime Lqy1/t;
            value = "lastRefreshTime"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "IJ)",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/DetailReportsResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/history-data/temp"
    .end annotation
.end method

.method public abstract getTRVOverallReports(Ljava/lang/String;Ljava/lang/String;IJ)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "startIndex"
        .end annotation
    .end param
    .param p4    # J
        .annotation runtime Lqy1/t;
            value = "lastRefreshTime"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "IJ)",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/OverallReportsResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/history-data/runtime"
    .end annotation
.end method

.method public abstract getThingComponent(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingComponentResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/components"
    .end annotation
.end method

.method public abstract getThingDetail(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingDetail;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/details"
    .end annotation
.end method

.method public abstract getThingEventLogList(Ljava/lang/String;Ljava/lang/String;Ljava/lang/Long;Ljava/lang/Long;ILjava/lang/String;Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/Long;
        .annotation runtime Lqy1/t;
            value = "afterTime"
        .end annotation
    .end param
    .param p4    # Ljava/lang/Long;
        .annotation runtime Lqy1/t;
            value = "beforeTime"
        .end annotation
    .end param
    .param p5    # I
        .annotation runtime Lqy1/t;
            value = "fetchSize"
        .end annotation
    .end param
    .param p6    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "filteredEventIds"
        .end annotation
    .end param
    .param p7    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "order"
        .end annotation
    .end param
    .param p8    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "fetchType"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/Long;",
            "Ljava/lang/Long;",
            "I",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingEventLogResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/events"
    .end annotation
.end method

.method public abstract getThingFeature(ZLjava/lang/String;Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Z
        .annotation runtime Lqy1/i;
            value = "isEdgeRequest"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p4    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "featureType"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(Z",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/google/gson/g;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/features/{featureType}"
    .end annotation
.end method

.method public abstract getThingFirmware(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingFirmware;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/firmwares/latest"
    .end annotation
.end method

.method public abstract getThingList(Ljava/lang/String;IILjava/lang/String;ZZZZ)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # I
        .annotation runtime Lqy1/t;
            value = "page"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "pageSize"
        .end annotation
    .end param
    .param p4    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "deviceTypes"
        .end annotation
    .end param
    .param p5    # Z
        .annotation runtime Lqy1/t;
            value = "includePcDevice"
        .end annotation
    .end param
    .param p6    # Z
        .annotation runtime Lqy1/t;
            value = "includeKasaShareDevices"
        .end annotation
    .end param
    .param p7    # Z
        .annotation runtime Lqy1/t;
            value = "includeMatterDevice"
        .end annotation
    .end param
    .param p8    # Z
        .annotation runtime Lqy1/t;
            value = "includeExternalVendorDeviceInfo"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "II",
            "Ljava/lang/String;",
            "ZZZZ)",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/common/PageListResult<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingInfo;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v2/things"
    .end annotation
.end method

.method public abstract getThingLocationList(Ljava/lang/String;IILjava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # I
        .annotation runtime Lqy1/t;
            value = "page"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "pageSize"
        .end annotation
    .end param
    .param p4    # Ljava/lang/String;
        .annotation build Landroidx/annotation/Nullable;
        .end annotation

        .annotation runtime Lqy1/t;
            value = "deviceTypes"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "II",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/common/PageListResult<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingLocationInfo;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/location"
    .end annotation
.end method

.method public varargs abstract getThingMeshConfigs(Ljava/lang/String;[Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # [Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "thingNames"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "[",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingMeshConfig;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/mesh/config"
    .end annotation
.end method

.method public abstract getThingMeshControllers(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingMeshControllers;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/controllers"
    .end annotation
.end method

.method public varargs abstract getThingMeshGroupVersions(Ljava/lang/String;[Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # [Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "thingNames"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "[",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingMeshGroupVersions;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v2/things/mesh/version"
    .end annotation
.end method

.method public abstract getThingModel(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingModelId"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingModel;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/models/{thingModelId}"
    .end annotation
.end method

.method public abstract getThingNewDevices(Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingNewDevices;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/new-device"
    .end annotation
.end method

.method public abstract getThingPresets(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/google/gson/g;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/presets"
    .end annotation
.end method

.method public abstract getThingRealTimeInfo(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRealTimeInfo;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/rt-info"
    .end annotation
.end method

.method public abstract getThingSetting(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingSetting;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/settings"
    .end annotation
.end method

.method public varargs abstract getThingShadows(ZLjava/lang/String;[Ljava/lang/String;)Lps1/r;
    .param p1    # Z
        .annotation runtime Lqy1/i;
            value = "isEdgeRequest"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p3    # [Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "thingNames"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(Z",
            "Ljava/lang/String;",
            "[",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingShadowListResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/shadows"
    .end annotation
.end method

.method public abstract getThingSupportInfo(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "typeList"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingSupportInfoResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/support-info"
    .end annotation
.end method

.method public abstract getThingUrgencyCode(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingUrgencyCode;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/urgencyCode"
    .end annotation
.end method

.method public abstract getThingUsage(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingUsage;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/usage"
    .end annotation
.end method

.method public abstract getThingUsageV2(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/common/IoTRequestBody;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/common/IoTRequestBody;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/common/IoTRequestBody<",
            "Lcom/google/gson/g;",
            ">;)",
            "Lps1/r<",
            "Lcom/google/gson/g;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/usage"
    .end annotation
.end method

.method public abstract getTimerRuleList(Ljava/lang/String;Ljava/lang/String;I)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "startIndex"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "I)",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleListResult<",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleTimer;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/things/{thingName}/rules?ruleType=timer"
    .end annotation
.end method

.method public abstract loadDeviceMailRelationships(Ljava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "deviceIds"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingOperateDevicesMailRelationshipResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/events/email-subscriptions"
    .end annotation
.end method

.method public abstract migrateDevice(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/DeviceMigrateParams;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/params/DeviceMigrateParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/transfer/account"
    .end annotation
.end method

.method public abstract muteThingEvent(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "msgTypes"
        .end annotation
    .end param
    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/events/mute"
    .end annotation
.end method

.method public abstract patchAddFrequentlyUsedEffect(Ljava/lang/String;ILjava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # I
        .annotation runtime Lqy1/t;
            value = "version"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "effectIds"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "I",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Ljava/util/List<",
            "Ljava/lang/String;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/p;
        value = "{url}/v2/lighting-effect/frequently-used-effect"
    .end annotation
.end method

.method public abstract patchDeleteFrequentlyUsedEffect(Ljava/lang/String;ILjava/lang/String;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # I
        .annotation runtime Lqy1/t;
            value = "version"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "effectIds"
        .end annotation
    .end param
    .annotation runtime Lqy1/b;
        value = "{url}/v2/lighting-effect/frequently-used-effect"
    .end annotation
.end method

.method public abstract proxyCloud(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingProxyCloudParams;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/params/ThingProxyCloudParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingProxyCloudParams;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingProxyCloudResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/proxy"
    .end annotation
.end method

.method public abstract removeAllThingEventLogs(Ljava/lang/String;Ljava/lang/String;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation runtime Lqy1/b;
        value = "{url}/v1/things/{thingName}/events"
    .end annotation
.end method

.method public abstract retrieveCustomizedEffects(Ljava/lang/String;IILjava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # I
        .annotation runtime Lqy1/t;
            value = "page"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "pageSize"
        .end annotation
    .end param
    .param p4    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "effectIds"
        .end annotation
    .end param
    .param p5    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "versions"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "II",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/common/PageListResult<",
            "Lcom/google/gson/g;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/lighting-effect/customized-effect"
    .end annotation
.end method

.method public abstract retrieveCustomizedEffectsV2(Ljava/lang/String;IILjava/lang/String;I)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # I
        .annotation runtime Lqy1/t;
            value = "page"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "pageSize"
        .end annotation
    .end param
    .param p4    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "effectIds"
        .end annotation
    .end param
    .param p5    # I
        .annotation runtime Lqy1/t;
            value = "version"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "II",
            "Ljava/lang/String;",
            "I)",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/common/PageListResult<",
            "Lcom/google/gson/g;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v2/lighting-effect/customized-effect"
    .end annotation
.end method

.method public abstract retrieveFrequentlyUsedEffect(Ljava/lang/String;III)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # I
        .annotation runtime Lqy1/t;
            value = "page"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "pageSize"
        .end annotation
    .end param
    .param p4    # I
        .annotation runtime Lqy1/t;
            value = "version"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "III)",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/common/PageListResult<",
            "Ljava/lang/String;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v2/lighting-effect/frequently-used-effect"
    .end annotation
.end method

.method public abstract retrieveLocalPassword(Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingRetrievePwdByQRCodeParams;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Lcom/tplink/iot/cloud/bean/thing/params/ThingRetrievePwdByQRCodeParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingRetrievePwdByQRCodeParams;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRetrievePwdResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/retrieveLocalPassword"
    .end annotation
.end method

.method public abstract retrievePredefinedEffectTemplates(Ljava/lang/String;IILjava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # I
        .annotation runtime Lqy1/t;
            value = "page"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "pageSize"
        .end annotation
    .end param
    .param p4    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "effectIds"
        .end annotation
    .end param
    .param p5    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "versions"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "II",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/common/PageListResult<",
            "Lcom/google/gson/g;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/lighting-effect/predefined-effect-template"
    .end annotation
.end method

.method public abstract retrievePredefinedEffects(Ljava/lang/String;IILjava/lang/String;Ljava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # I
        .annotation runtime Lqy1/t;
            value = "page"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "pageSize"
        .end annotation
    .end param
    .param p4    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "effectIds"
        .end annotation
    .end param
    .param p5    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "versions"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "II",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/common/PageListResult<",
            "Lcom/google/gson/g;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v1/lighting-effect/predefined-effect"
    .end annotation
.end method

.method public abstract retrievePredefinedEffectsV2(Ljava/lang/String;IIILjava/lang/String;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # I
        .annotation runtime Lqy1/t;
            value = "version"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "page"
        .end annotation
    .end param
    .param p4    # I
        .annotation runtime Lqy1/t;
            value = "pageSize"
        .end annotation
    .end param
    .param p5    # Ljava/lang/String;
        .annotation runtime Lqy1/t;
            value = "effectIds"
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "III",
            "Ljava/lang/String;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/common/PageListResult<",
            "Lcom/google/gson/g;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/f;
        value = "{url}/v2/lighting-effect/predefined-effect"
    .end annotation
.end method

.method public abstract setSubDeviceQuickSetupInfo(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/SubThingQuickSetupInfoListParams;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/params/SubThingQuickSetupInfoListParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/SubThingQuickSetupInfoListParams;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/SubThingSettingResultListResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/onboarding/sub-things/setting"
    .end annotation
.end method

.method public abstract subscribeDataTrafficMailInAddLast(Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingSimCardOverLimitMailDeviceIdsParamsList;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Lcom/tplink/iot/cloud/bean/thing/params/ThingSimCardOverLimitMailDeviceIdsParamsList;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingSimCardOverLimitMailDeviceIdsParamsList;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingOperateDevicesMailRelationshipResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/n;
        value = "{url}/v1/events/email-subscriptions/messages"
    .end annotation
.end method

.method public abstract syncDeviceStatus(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/syncdevicestatus/common/BindSyncDeviceStatus;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/syncdevicestatus/common/BindSyncDeviceStatus;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/sync/status"
    .end annotation
.end method

.method public abstract syncThingLat(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingSyncLatParams;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/params/ThingSyncLatParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation runtime Lqy1/o;
        value = "{url}/v2/things/{thingName}/sync-lat"
    .end annotation
.end method

.method public abstract unbindThing(Ljava/lang/String;Ljava/lang/String;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/unbind"
    .end annotation
.end method

.method public abstract unsubscribeDeviceMailRelationship(Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingSimCardOverLimitMailDeviceIdsParamsList;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Lcom/tplink/iot/cloud/bean/thing/params/ThingSimCardOverLimitMailDeviceIdsParamsList;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingSimCardOverLimitMailDeviceIdsParamsList;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingOperateDevicesMailRelationshipResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/h;
        hasBody = true
        method = "DELETE"
        path = "{url}/v1/events/email-subscriptions/messages"
    .end annotation
.end method

.method public abstract updateAwayModeRule(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleAwayMode;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "ruleId"
        .end annotation
    .end param
    .param p4    # Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleAwayMode;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleAwayMode;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleUpdateResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/p;
        value = "{url}/v1/things/{thingName}/rules/{ruleId}/type/awayMode"
    .end annotation
.end method

.method public abstract updateCommonDevice(Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingCommonDeviceParams;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Lcom/tplink/iot/cloud/bean/thing/params/ThingCommonDeviceParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingCommonDeviceParams;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingCommonDeviceResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/common-device"
    .end annotation
.end method

.method public abstract updateCustomAction(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/smart/common/SmartInfo;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/smart/common/SmartInfo;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/custom/action"
    .end annotation
.end method

.method public abstract updateCustomizedEffect(Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingLightingEffectParams;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Lcom/tplink/iot/cloud/bean/thing/params/ThingLightingEffectParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingLightingEffectParams;",
            ")",
            "Lps1/r<",
            "Lcom/google/gson/g;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/p;
        value = "{url}/v1/lighting-effect/customized-effect"
    .end annotation
.end method

.method public abstract updateCustomizedEffectV2(Ljava/lang/String;ILcom/tplink/iot/cloud/bean/thing/params/ThingLightingEffectParams;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # I
        .annotation runtime Lqy1/t;
            value = "version"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/params/ThingLightingEffectParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "I",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingLightingEffectParams;",
            ")",
            "Lps1/r<",
            "Lcom/google/gson/g;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/p;
        value = "{url}/v2/lighting-effect/customized-effect"
    .end annotation
.end method

.method public abstract updateDoorLockThingEventLogSetting(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/common/ThingEventLogSetting;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/common/ThingEventLogSetting;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation runtime Lqy1/n;
        value = "{url}/v1/things/{thingName}/doorlock/log/setting"
    .end annotation
.end method

.method public abstract updateFrequentlyUsedEffectOrder(Ljava/lang/String;ILcom/google/gson/g;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # I
        .annotation runtime Lqy1/t;
            value = "version"
        .end annotation
    .end param
    .param p3    # Lcom/google/gson/g;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "I",
            "Lcom/google/gson/g;",
            ")",
            "Lps1/r<",
            "Ljava/util/List<",
            "Ljava/lang/String;",
            ">;>;"
        }
    .end annotation

    .annotation runtime Lqy1/p;
        value = "{url}/v2/lighting-effect/frequently-used-effect/order"
    .end annotation
.end method

.method public abstract updateGuardModeRule(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleGuardMode;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "ruleId"
        .end annotation
    .end param
    .param p4    # Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleGuardMode;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleGuardMode;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleUpdateResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/p;
        value = "{url}/v1/things/{thingName}/rules/{ruleId}/type/guardMode"
    .end annotation
.end method

.method public abstract updateKasaSetting(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/KasaSettingParams;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/params/KasaSettingParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation runtime Lqy1/n;
        value = "{url}/v2/things/{thingName}/kasa-settings"
    .end annotation
.end method

.method public abstract updateLightEffectRule(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleLightEffect;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "ruleId"
        .end annotation
    .end param
    .param p4    # Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleLightEffect;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleLightEffect;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleUpdateResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/p;
        value = "{url}/v1/things/{thingName}/rules/{ruleId}/type/dynamicLightEffect"
    .end annotation
.end method

.method public abstract updateMsgPushSettings(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/common/ThingMsgPushSettings;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/common/ThingMsgPushSettings;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/events/push-settings"
    .end annotation
.end method

.method public abstract updateMusicRhythmMode(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleMusicRhythmMode;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "ruleId"
        .end annotation
    .end param
    .param p4    # Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleMusicRhythmMode;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleMusicRhythmMode;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleUpdateResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/p;
        value = "{url}/v1/things/{thingName}/rules/{ruleId}/type/musicRhythmMode"
    .end annotation
.end method

.method public abstract updateScheduleRule(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleSchedule;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "ruleId"
        .end annotation
    .end param
    .param p4    # Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleSchedule;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleSchedule;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleUpdateResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/p;
        value = "{url}/v1/things/{thingName}/rules/{ruleId}/type/schedule"
    .end annotation
.end method

.method public abstract updateScreenManageDeviceConfig(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/result/ScreenManageConfigParam;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "terminalId"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/result/ScreenManageConfigParam;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/result/ScreenManageConfigParam;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ScreenManageConfigResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/o;
        value = "{url}/v1/access-control/{terminalId}/controllable-config"
    .end annotation
.end method

.method public abstract updateSmartControlScheduleRule(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/result/EditSchedule;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "ruleId"
        .end annotation
    .end param
    .param p4    # Lcom/tplink/iot/cloud/bean/thing/result/EditSchedule;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/result/EditSchedule;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleUpdateResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/p;
        value = "{url}/v1/things/{thingName}/rules/{ruleId}/type/smartControlSchedule"
    .end annotation
.end method

.method public abstract updateSmartModeRules(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/result/rules/SmartModeV2;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/result/rules/SmartModeV2;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/result/rules/SmartModeV2;",
            ")",
            "Lps1/r<",
            "Lcom/google/gson/g;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/p;
        value = "{url}/v1/things/{thingName}/rules/everyday/type/smartMode"
    .end annotation
.end method

.method public abstract updateSubscribeDeviceMailRelationship(Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingSimCardOverLimitMailUpdateParamsList;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Lcom/tplink/iot/cloud/bean/thing/params/ThingSimCardOverLimitMailUpdateParamsList;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingSimCardOverLimitMailUpdateParamsList;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingOperateDevicesMailRelationshipResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/n;
        value = "{url}/v1/events/email-subscriptions"
    .end annotation
.end method

.method public abstract updateThingFeature(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Lcom/google/gson/g;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "featureType"
        .end annotation
    .end param
    .param p4    # Lcom/google/gson/g;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/google/gson/g;",
            ")",
            "Lps1/r<",
            "Lcom/google/gson/g;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/n;
        value = "{url}/v1/things/{thingName}/features/{featureType}"
    .end annotation
.end method

.method public abstract updateThingNewDevices(Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/common/ThingNewDevices;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Lcom/tplink/iot/cloud/bean/thing/common/ThingNewDevices;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/new-device"
    .end annotation
.end method

.method public abstract updateThingPresets(Ljava/lang/String;Ljava/lang/String;Lcom/google/gson/g;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/google/gson/g;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/presets"
    .end annotation
.end method

.method public abstract updateThingPresets(Ljava/lang/String;Ljava/lang/String;Ljava/lang/Integer;Lcom/google/gson/g;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/Integer;
        .annotation runtime Lqy1/t;
            value = "index"
        .end annotation
    .end param
    .param p4    # Lcom/google/gson/g;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/presets"
    .end annotation
.end method

.method public abstract updateThingSetting(Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/common/ThingSetting;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Lcom/tplink/iot/cloud/bean/thing/common/ThingSetting;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation runtime Lqy1/n;
        value = "{url}/v1/things/{thingName}/settings"
    .end annotation
.end method

.method public abstract updateThingShadow(ZLjava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingShadowUpdateParams;)Lps1/r;
    .param p1    # Z
        .annotation runtime Lqy1/i;
            value = "isEdgeRequest"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p4    # Lcom/tplink/iot/cloud/bean/thing/params/ThingShadowUpdateParams;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(Z",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/params/ThingShadowUpdateParams;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingShadowUpdateResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/n;
        value = "{url}/v1/things/{thingName}/shadows"
    .end annotation
.end method

.method public abstract updateTimerRule(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleTimer;)Lps1/r;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "ruleId"
        .end annotation
    .end param
    .param p4    # Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleTimer;
        .annotation runtime Lqy1/a;
        .end annotation
    .end param
    .annotation system Ldalvik/annotation/Signature;
        value = {
            "(",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Ljava/lang/String;",
            "Lcom/tplink/iot/cloud/bean/thing/common/ThingRuleTimer;",
            ")",
            "Lps1/r<",
            "Lcom/tplink/iot/cloud/bean/thing/result/ThingRuleUpdateResult;",
            ">;"
        }
    .end annotation

    .annotation runtime Lqy1/p;
        value = "{url}/v1/things/{thingName}/rules/{ruleId}/type/timer"
    .end annotation
.end method

.method public abstract upgradeThingFirmware(Ljava/lang/String;Ljava/lang/String;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .annotation runtime Lqy1/o;
        value = "{url}/v1/things/{thingName}/command/firmware-upgrade"
    .end annotation
.end method

.method public abstract uploadPanoramaView(Ljava/lang/String;Ljava/lang/String;ILokhttp3/MultipartBody$Part;)Lps1/a;
    .param p1    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            encoded = true
            value = "url"
        .end annotation
    .end param
    .param p2    # Ljava/lang/String;
        .annotation runtime Lqy1/s;
            value = "thingName"
        .end annotation
    .end param
    .param p3    # I
        .annotation runtime Lqy1/t;
            value = "angle"
        .end annotation
    .end param
    .param p4    # Lokhttp3/MultipartBody$Part;
        .annotation runtime Lqy1/q;
        .end annotation
    .end param
    .annotation runtime Lqy1/l;
    .end annotation

    .annotation runtime Lqy1/p;
        value = "{url}/v1/things/{thingName}/fullView"
    .end annotation
.end method
