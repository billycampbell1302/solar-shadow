.class Lcom/tplink/libiotcloud/repository/ThingCloudRepository$a;
.super Ljava/lang/Object;
.source "r8-map-id-ef78c9a9df7475e0fdbce3ce31a6e86231b5ccbf0059b6270d6effeeba07ec9d"

# interfaces
.implements Lts1/l;


# annotations
.annotation system Ldalvik/annotation/EnclosingMethod;
    value = Lcom/tplink/libiotcloud/repository/ThingCloudRepository;->X3(Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingShadowUpdateParams;Lorg/eclipse/paho/client/mqttv3/IMqttMessageListener;)Lps1/r;
.end annotation

.annotation system Ldalvik/annotation/InnerClass;
    accessFlags = 0x0
    name = null
.end annotation


# instance fields
.field final synthetic a:Ljava/lang/String;

.field final synthetic b:Ljava/lang/String;

.field final synthetic c:Lcom/tplink/iot/cloud/bean/thing/params/ThingShadowUpdateParams;

.field final synthetic d:J

.field final synthetic e:Lcom/tplink/libiotcloud/repository/ThingCloudRepository;


# direct methods
.method constructor <init>(Lcom/tplink/libiotcloud/repository/ThingCloudRepository;Ljava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingShadowUpdateParams;J)V
    .registers 7

    .line 1
    iput-object p1, p0, Lcom/tplink/libiotcloud/repository/ThingCloudRepository$a;->e:Lcom/tplink/libiotcloud/repository/ThingCloudRepository;

    .line 2
    .line 3
    iput-object p2, p0, Lcom/tplink/libiotcloud/repository/ThingCloudRepository$a;->a:Ljava/lang/String;

    .line 4
    .line 5
    iput-object p3, p0, Lcom/tplink/libiotcloud/repository/ThingCloudRepository$a;->b:Ljava/lang/String;

    .line 6
    .line 7
    iput-object p4, p0, Lcom/tplink/libiotcloud/repository/ThingCloudRepository$a;->c:Lcom/tplink/iot/cloud/bean/thing/params/ThingShadowUpdateParams;

    .line 8
    .line 9
    iput-wide p5, p0, Lcom/tplink/libiotcloud/repository/ThingCloudRepository$a;->d:J

    .line 10
    .line 11
    invoke-direct {p0}, Ljava/lang/Object;-><init>()V

    .line 12
    .line 13
    .line 14
    return-void
.end method

.method public static synthetic a(JLjava/lang/Throwable;)V
    .registers 18

    .line 1
    invoke-static {}, Ljava/lang/System;->currentTimeMillis()J

    .line 2
    .line 3
    .line 4
    move-result-wide v0

    .line 5
    invoke-static {}, Lcom/tplink/libiotcloud/repository/ThingCloudRepository;->I1()Ljava/lang/String;

    .line 6
    .line 7
    .line 8
    move-result-object v6

    .line 9
    invoke-static {}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->getInstance()Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;

    .line 10
    .line 11
    .line 12
    move-result-object v2

    .line 13
    invoke-static/range {p0 .. p1}, Ljava/lang/Long;->valueOf(J)Ljava/lang/Long;

    .line 14
    .line 15
    .line 16
    move-result-object v8

    .line 17
    invoke-static {v0, v1}, Ljava/lang/Long;->valueOf(J)Ljava/lang/Long;

    .line 18
    .line 19
    .line 20
    move-result-object v9

    .line 21
    const/4 v12, 0x0

    .line 22
    sget-object v13, Ljava/lang/Boolean;->TRUE:Ljava/lang/Boolean;

    .line 23
    .line 24
    const-string v3, "cloudInteractionTracking"

    .line 25
    .line 26
    const-string v4, "ds_delta"

    .line 27
    .line 28
    const-string v7, "/v1/things/{thingName}/shadows"

    .line 29
    .line 30
    const-string v10, "PATCH"

    .line 31
    .line 32
    const/4 v11, 0x0

    .line 33
    move-object v14, v13

    .line 34
    move-object/from16 v5, p2

    .line 35
    .line 36
    invoke-virtual/range {v2 .. v14}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->httpTrackingWithTransaction(Ljava/lang/String;Ljava/lang/String;Ljava/lang/Throwable;Ljava/lang/String;Ljava/lang/String;Ljava/lang/Long;Ljava/lang/Long;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/Boolean;Ljava/lang/Boolean;)V

    .line 37
    .line 38
    .line 39
    return-void
.end method

.method public static synthetic b(JLcom/tplink/iot/cloud/bean/thing/result/ThingShadowUpdateResult;)V
    .registers 18

    .line 1
    invoke-static {}, Ljava/lang/System;->currentTimeMillis()J

    .line 2
    .line 3
    .line 4
    move-result-wide v0

    .line 5
    invoke-static {}, Lcom/tplink/libiotcloud/repository/ThingCloudRepository;->I1()Ljava/lang/String;

    .line 6
    .line 7
    .line 8
    move-result-object v6

    .line 9
    invoke-virtual/range {p2 .. p2}, Lcom/tplink/iot/cloud/bean/thing/result/ThingShadowUpdateResult;->getRequestId()Ljava/lang/String;

    .line 10
    .line 11
    .line 12
    move-result-object v12

    .line 13
    invoke-static {}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->getInstance()Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;

    .line 14
    .line 15
    .line 16
    move-result-object v2

    .line 17
    invoke-static/range {p0 .. p1}, Ljava/lang/Long;->valueOf(J)Ljava/lang/Long;

    .line 18
    .line 19
    .line 20
    move-result-object v8

    .line 21
    invoke-static {v0, v1}, Ljava/lang/Long;->valueOf(J)Ljava/lang/Long;

    .line 22
    .line 23
    .line 24
    move-result-object v9

    .line 25
    sget-object v13, Ljava/lang/Boolean;->TRUE:Ljava/lang/Boolean;

    .line 26
    .line 27
    sget-object v14, Ljava/lang/Boolean;->FALSE:Ljava/lang/Boolean;

    .line 28
    .line 29
    const-string v3, "cloudInteractionTracking"

    .line 30
    .line 31
    const-string v4, "ds_delta"

    .line 32
    .line 33
    const/4 v5, 0x0

    .line 34
    const-string v7, "/v1/things/{thingName}/shadows"

    .line 35
    .line 36
    const-string v10, "PATCH"

    .line 37
    .line 38
    const/4 v11, 0x0

    .line 39
    invoke-virtual/range {v2 .. v14}, Lcom/tplink/libutility/apm/sla/CloudRequestTrackManager;->httpTrackingWithTransaction(Ljava/lang/String;Ljava/lang/String;Ljava/lang/Throwable;Ljava/lang/String;Ljava/lang/String;Ljava/lang/Long;Ljava/lang/Long;Ljava/lang/String;Ljava/lang/String;Ljava/lang/String;Ljava/lang/Boolean;Ljava/lang/Boolean;)V

    .line 40
    .line 41
    .line 42
    return-void
.end method


# virtual methods
.method public bridge synthetic apply(Ljava/lang/Object;)Ljava/lang/Object;
    .registers 2

    .line 1
    check-cast p1, Ljava/lang/String;

    .line 2
    .line 3
    invoke-virtual {p0, p1}, Lcom/tplink/libiotcloud/repository/ThingCloudRepository$a;->c(Ljava/lang/String;)Lps1/u;

    .line 4
    .line 5
    .line 6
    move-result-object p1

    .line 7
    return-object p1
.end method

.method public c(Ljava/lang/String;)Lps1/u;
    .registers 7

    .line 1
    iget-object v0, p0, Lcom/tplink/libiotcloud/repository/ThingCloudRepository$a;->a:Ljava/lang/String;

    .line 2
    .line 3
    invoke-static {v0, p1}, Landroid/text/TextUtils;->equals(Ljava/lang/CharSequence;Ljava/lang/CharSequence;)Z

    .line 4
    .line 5
    .line 6
    move-result v0

    .line 7
    iget-object v1, p0, Lcom/tplink/libiotcloud/repository/ThingCloudRepository$a;->e:Lcom/tplink/libiotcloud/repository/ThingCloudRepository;

    .line 8
    .line 9
    invoke-static {v1}, Lcom/tplink/libiotcloud/repository/ThingCloudRepository;->p0(Lcom/tplink/libiotcloud/repository/ThingCloudRepository;)Lcom/tplink/iot/cloud/api/ThingApi;

    .line 10
    .line 11
    .line 12
    move-result-object v1

    .line 13
    iget-object v2, p0, Lcom/tplink/libiotcloud/repository/ThingCloudRepository$a;->b:Ljava/lang/String;

    .line 14
    .line 15
    iget-object v3, p0, Lcom/tplink/libiotcloud/repository/ThingCloudRepository$a;->c:Lcom/tplink/iot/cloud/bean/thing/params/ThingShadowUpdateParams;

    .line 16
    .line 17
    invoke-interface {v1, v0, p1, v2, v3}, Lcom/tplink/iot/cloud/api/ThingApi;->updateThingShadow(ZLjava/lang/String;Ljava/lang/String;Lcom/tplink/iot/cloud/bean/thing/params/ThingShadowUpdateParams;)Lps1/r;

    .line 18
    .line 19
    .line 20
    move-result-object v1

    .line 21
    iget-wide v2, p0, Lcom/tplink/libiotcloud/repository/ThingCloudRepository$a;->d:J

    .line 22
    .line 23
    new-instance v4, Lcom/tplink/libiotcloud/repository/l7;

    .line 24
    .line 25
    invoke-direct {v4, v2, v3}, Lcom/tplink/libiotcloud/repository/l7;-><init>(J)V

    .line 26
    .line 27
    .line 28
    invoke-virtual {v1, v4}, Lps1/r;->W(Lts1/g;)Lps1/r;

    .line 29
    .line 30
    .line 31
    move-result-object v1

    .line 32
    iget-wide v2, p0, Lcom/tplink/libiotcloud/repository/ThingCloudRepository$a;->d:J

    .line 33
    .line 34
    new-instance v4, Lcom/tplink/libiotcloud/repository/m7;

    .line 35
    .line 36
    invoke-direct {v4, v2, v3}, Lcom/tplink/libiotcloud/repository/m7;-><init>(J)V

    .line 37
    .line 38
    .line 39
    invoke-virtual {v1, v4}, Lps1/r;->Y(Lts1/g;)Lps1/r;

    .line 40
    .line 41
    .line 42
    move-result-object v1

    .line 43
    new-instance v2, Lcom/tplink/libiotcloud/repository/ThingCloudRepository$a$a;

    .line 44
    .line 45
    invoke-direct {v2, p0}, Lcom/tplink/libiotcloud/repository/ThingCloudRepository$a$a;-><init>(Lcom/tplink/libiotcloud/repository/ThingCloudRepository$a;)V

    .line 46
    .line 47
    .line 48
    invoke-virtual {v1, v2}, Lps1/r;->j0(Lts1/l;)Lps1/r;

    .line 49
    .line 50
    .line 51
    move-result-object v1

    .line 52
    invoke-static {v0, p1}, Lhs0/g;->c(ZLjava/lang/String;)Lps1/v;

    .line 53
    .line 54
    .line 55
    move-result-object p1

    .line 56
    invoke-virtual {v1, p1}, Lps1/r;->p(Lps1/v;)Lps1/r;

    .line 57
    .line 58
    .line 59
    move-result-object p1

    .line 60
    return-object p1
.end method
